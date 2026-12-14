const jwt = require('jsonwebtoken');
const { pool } = require('../db/pool');
const { logAudit } = require('../services/auditLogger');

const roles = new Set(['worker', 'nominee', 'admin', 'caseworker', 'agency']);
const publicFixtureEmails = new Set(['rahim@demo.com', 'karim@demo.com', 'fatema@demo.com']);
// Roles that can see or change other people's data. None may ever belong to a published demo identity.
const privilegedRoles = new Set(['admin', 'caseworker', 'agency']);
const demoDomain = '@demo.com';
const maxId = 9223372036854775807n;
const resourceOwner = Symbol('resourceOwner');
const tokenIssuer = 'shottikina';
// Tokens signed before the rename carry the old issuer. They expire within an hour, so accepting it keeps
// everyone signed in across the deploy. shortcut: drop 'probashi-shield' once a deploy is a day old.
const acceptedIssuers = [tokenIssuer, 'probashi-shield'];
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecordId(id) {
  if (typeof id === 'number') return Number.isSafeInteger(id) && id > 0;
  return typeof id === 'string' && /^[1-9]\d{0,19}$/.test(id) && BigInt(id) <= maxId;
}

// Demo identities are published with their password, so they are treated as public. Any @demo.com
// account is refused every privileged role (this retires the former admin@demo.com and
// caseworker@demo.com), and the three published worker/nominee fixtures work only when DEMO_MODE=true.
function demoAccountAllowed(email, role) {
  const key = email.toLowerCase();
  if (key.endsWith(demoDomain) && privilegedRoles.has(role)) return false;
  return !publicFixtureEmails.has(key) || process.env.DEMO_MODE === 'true';
}

async function authenticate(req, res, next) {
  const bearer = req.get('Authorization')?.match(/^Bearer +(\S+)$/i);
  if (!bearer) return res.status(401).json({ error: 'Unauthorized' });

  let claims;
  try {
    claims = jwt.verify(bearer[1], process.env.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: acceptedIssuers,
    });
  } catch {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (!isRecordId(claims?.id) || typeof claims.email !== 'string' || !claims.email || !roles.has(claims.role)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (!demoAccountAllowed(claims.email, claims.role)) return res.status(401).json({ error: 'Unauthorized' });
  // Tokens issued before sign-out existed carry no jti or session version; they expire within the hour.
  const sessionVersion = claims.sv ?? 0;
  if ((claims.jti !== undefined && !uuidPattern.test(String(claims.jti))) || !Number.isSafeInteger(sessionVersion)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  // Every token is checked against the current account, so a deleted account, a changed email or a changed
  // role (for example a worker approved as an agency representative, or a revoked caseworker) ends the
  // old session at once instead of when the token expires. Signing out revokes that one token, and raising
  // users.session_version ends every session of the account.
  {
    const { rowCount } = await pool.query(
      `SELECT 1 FROM probashi_shield.users u WHERE u.id = $1 AND lower(u.email) = $2 AND u.role = $3
         AND u.session_version = $4
         AND NOT EXISTS (SELECT 1 FROM probashi_shield.revoked_tokens r WHERE r.jti = $5)`,
      [claims.id, claims.email.toLowerCase(), claims.role, sessionVersion, claims.jti ?? null]);
    if (!rowCount) return res.status(401).json({ error: 'Unauthorized' });
  }
  if (claims.role === 'agency') {
    const { rowCount } = await pool.query(
      `SELECT 1 FROM probashi_shield.agency_accounts aa
       JOIN probashi_shield.users u ON u.id = aa.user_id
       WHERE aa.user_id = $1 AND aa.verified = true AND u.role = 'agency'`,
      [claims.id],
    );
    if (!rowCount) return res.status(401).json({ error: 'Unauthorized' });
  }

  req.user = { id: claims.id, email: claims.email, role: claims.role };
  req.session = { jti: claims.jti ?? null, expiresAt: claims.exp };
  return next();
}

// For routes that are open to everyone but treat signed-in people differently. No Authorization header means
// an anonymous visitor (req.user stays undefined); a header that is sent must be valid, so an expired session
// gets its 401 instead of being silently downgraded.
function authenticateOptional(req, res, next) {
  return req.get('Authorization') === undefined ? next() : authenticate(req, res, next);
}

// Every 403 is logged: record-level denials name the record's owner, and
// role denials (for example a worker calling an admin route) name the endpoint.
async function denyAccess(req, res, requiredRoles) {
  const ownership = req[resourceOwner];
  const path = req.originalUrl.split('?')[0].slice(0, 200);
  let entry;
  if (ownership && String(req.user.id) !== String(ownership.workerId)) {
    const { workerId, entityType = 'worker', entityId = workerId } = ownership;
    entry = { targetUserId: workerId, entityType, entityId, details: { method: req.method, path, role: req.user.role } };
  } else if (!ownership && requiredRoles) {
    entry = {
      targetUserId: null,
      entityType: 'endpoint',
      entityId: req.user.id,
      details: { method: req.method, path, role: req.user.role, requiredRoles },
    };
  }
  if (entry) {
    try {
      await logAudit({ actorId: req.user.id, action: 'UNAUTHORIZED_ACCESS_ATTEMPT', ...entry });
    } catch (error) {
      console.error('Failed to record denied access', error.code || error.name);
    }
  }
  return res.status(403).json({ error: 'Forbidden' });
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    if (!allowedRoles.includes(req.user.role)) {
      return denyAccess(req, res, allowedRoles);
    }
    return next();
  };
}

// Resolve { workerId, entityType, entityId } for the requested record,
// or return null if it is missing. Run this before route-specific role restrictions.
function verifyResourceAccess(getOwnerIds) {
  return async (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });

    const ownership = await getOwnerIds(req);
    if (!ownership) return res.status(404).json({ error: 'Not Found' });

    const { workerId } = ownership;
    if (!isRecordId(workerId)) throw new Error('Resource owner lookup must return a valid worker ID.');
    req[resourceOwner] = ownership;

    if (req.user.role === 'admin' || (req.user.role === 'worker' && String(req.user.id) === String(workerId))) {
      return next();
    }

    return denyAccess(req, res);
  };
}

module.exports = { authenticate, authenticateOptional, requireRole, verifyResourceAccess, tokenIssuer, isRecordId, demoAccountAllowed, privilegedRoles };
