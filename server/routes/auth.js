const { randomUUID } = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require('../db/pool');
const { authenticate, tokenIssuer, demoAccountAllowed, privilegedRoles } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');
const { logAudit } = require('../services/auditLogger');

// Published in the README and on the login page for the synthetic worker and nominee demo accounts.
const publishedDemoPassword = 'Password123!';

const router = express.Router();
const passwordHashRounds = 12;
const localPartPattern = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i;
const domainPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function normalizeEmail(value) {
  if (typeof value !== 'string') return null;

  const email = value.trim().toLowerCase();
  const [localPart, domain, extra] = email.split('@');
  if (!domain || extra !== undefined || email.length > 254 || localPart.length > 64) return null;
  if (!localPartPattern.test(localPart) || !domainPattern.test(domain)) return null;

  return email;
}

function validPassword(value) {
  return typeof value === 'string' && value.length > 0 && Buffer.byteLength(value, 'utf8') <= 72;
}

// Registration is limited per address and, because there is no captcha, by a ceiling across all addresses.
// The per-address limit runs first so one address cannot spend the shared ceiling.
const registrationWindowMs = 60 * 60 * 1000;
router.post('/register', rateLimit({ limit: 12, windowMs: registrationWindowMs }),
  rateLimit({ limit: 300, windowMs: registrationWindowMs, key: () => 'all' }), async (req, res) => {
  const { name, email: emailInput, password } = req.body ?? {};
  const email = normalizeEmail(emailInput);
  const displayName = typeof name === 'string' ? name.trim() : '';
  if (!displayName || Array.from(displayName).length > 150 || /[\u0000-\u001f\u007f]/.test(displayName)) {
    return res.status(400).json({ error: 'Name must contain 1 to 150 characters.' });
  }
  if (!email || email.endsWith('@demo.com')) {
    return res.status(400).json({ error: 'A valid email is required.' });
  }
  if (!validPassword(password) || Array.from(password).length < 8) {
    return res.status(400).json({ error: 'Password must contain at least 8 characters and at most 72 UTF-8 bytes.' });
  }

  const passwordHash = await bcrypt.hash(password, passwordHashRounds);
  try {
    const { rows } = await pool.query(
      `INSERT INTO probashi_shield.users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'worker') RETURNING id`,
      [displayName, email, passwordHash]
    );
    return res.status(201).json({ user: { id: rows[0].id, name: displayName, email, role: 'worker' } });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'An account with that email already exists.' });
    }
    throw error;
  }
});

// Brute-force guard. Failed sign-ins are counted per account and address, so someone guessing from one
// address cannot lock the real owner out from another; a much higher count per account across all
// addresses stops a distributed guess. Addresses come from req.ip, which is the client only when
// TRUST_PROXY_HOPS matches the hosting proxy chain. In-memory: per instance, reset on restart.
const failureWindowMs = 15 * 60 * 1000;
const failureLimits = { client: 10, account: 100 };
const failures = new Map();

function failureKeys(email, ip) {
  return [[`client:${email}|${ip}`, failureLimits.client], [`account:${email}`, failureLimits.account]];
}

function lockedFor(email, ip, now = Date.now()) {
  let wait = 0;
  for (const [key, limit] of failureKeys(email, ip)) {
    const entry = failures.get(key);
    if (!entry || now - entry.first > failureWindowMs) {
      failures.delete(key);
    } else if (entry.count >= limit) {
      wait = Math.max(wait, Math.ceil((entry.first + failureWindowMs - now) / 1000));
    }
  }
  return wait;
}

function recordFailure(email, ip, now = Date.now()) {
  for (const [key] of failureKeys(email, ip)) {
    const entry = failures.get(key);
    if (!entry || now - entry.first > failureWindowMs) failures.set(key, { first: now, count: 1 });
    else entry.count += 1;
  }
  while (failures.size > 20_000) failures.delete(failures.keys().next().value);
}

// Compared against when the email is unknown, so response time does not reveal which accounts exist.
const dummyHash = bcrypt.hashSync('timing-equalizer', passwordHashRounds);

router.post('/login', rateLimit({ limit: 40, windowMs: failureWindowMs }), async (req, res) => {
  const { email: emailInput, password } = req.body ?? {};
  const email = normalizeEmail(emailInput);
  if (!email || !validPassword(password)) {
    return res.status(400).json({ error: 'A valid email and password are required.' });
  }
  const retryAfter = lockedFor(email, req.ip);
  if (retryAfter) {
    res.set('Retry-After', String(retryAfter));
    return res.status(429).json({ error: `Too many failed sign-in attempts. Try again in ${Math.ceil(retryAfter / 60)} minute(s).` });
  }

  const { rows } = await pool.query(
    'SELECT id, name, email, password_hash, role, session_version FROM probashi_shield.users WHERE lower(email) = $1 LIMIT 1',
    [email]
  );
  const account = rows[0];
  const passwordMatches = await bcrypt.compare(password, account?.password_hash ?? dummyHash);
  if (!account || !passwordMatches || !demoAccountAllowed(account.email, account.role)) {
    recordFailure(email, req.ip);
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  failures.delete(failureKeys(email, req.ip)[0][0]);
  // A privileged account protected only by the published demo password is effectively public. Refuse it
  // and record the attempt so an operator rotates the password.
  if (privilegedRoles.has(account.role) && password === publishedDemoPassword) {
    await logAudit({
      actorId: null, targetUserId: account.id, action: 'PRIVILEGED_DEMO_PASSWORD_REFUSED',
      entityType: 'user', entityId: account.id, details: { role: account.role },
    }).catch(() => {});
    return res.status(403).json({
      error: 'This account uses the published demo password and cannot sign in. An operator must set a new password.',
    });
  }

  const { id, name, role } = account;
  const user = { id, name, email: account.email, role };
  const token = jwt.sign({ id, email: user.email, role, sv: account.session_version ?? 0 }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
    issuer: tokenIssuer,
    jwtid: randomUUID(),
  });
  return res.json({ token, user });
});

router.get('/me', authenticate, async (req, res) => {
  const { rows } = await pool.query('SELECT id, name, email, role FROM probashi_shield.users WHERE id = $1', [req.user.id]);
  const user = rows[0];
  if (!user) {
    return res.status(401).json({ error: 'Account no longer exists.' });
  }
  return res.json({ user });
});

// Signing out revokes this token on the server, so a copied token stops working too. Other sessions of the
// same account (for example other people using a shared demo account) are unaffected. Expired entries are
// removed as new ones arrive.
router.post('/logout', authenticate, async (req, res) => {
  const { jti, expiresAt } = req.session;
  if (jti) {
    await pool.query(
      `INSERT INTO probashi_shield.revoked_tokens (jti, user_id, expires_at) VALUES ($1, $2, to_timestamp($3))
       ON CONFLICT (jti) DO NOTHING`, [jti, req.user.id, expiresAt]);
    await pool.query('DELETE FROM probashi_shield.revoked_tokens WHERE expires_at < now()');
  }
  return res.status(204).end();
});

module.exports = router;
module.exports.normalizeEmail = normalizeEmail;
