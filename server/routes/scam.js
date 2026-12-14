const express = require('express');
const { pool } = require('../db/pool');
const { authenticateOptional } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');
const { logAudit } = require('../services/auditLogger');
const { countPublicCheck } = require('../services/publicChecks');
const { checkMessage, maxLength, minLength } = require('../services/scamDetector');

const router = express.Router();

const signedInLimit = rateLimit({ limit: 30, windowMs: 60_000, key: req => req.user.id });
const publicLimit = rateLimit({ limit: 10, windowMs: 60_000 });

// Checks a pasted recruitment message, with or without signing in. The message is never stored. For a signed-in
// person the audit log records that a check ran, its level, the indicator codes and whether AI was used; for
// anyone else only the day's total goes up.
router.post('/check', authenticateOptional, (req, res, next) => (req.user ? signedInLimit : publicLimit)(req, res, next), async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const length = Array.from(text).length;
  if (Object.keys(body).some(key => key !== 'text' && key !== 'useAi') || (body.useAi !== undefined && typeof body.useAi !== 'boolean')) {
    return res.status(400).json({ error: 'Send text and, optionally, useAi (true or false).' });
  }
  if (length < minLength || length > maxLength || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    return res.status(400).json({ error: `text must contain ${minLength} to ${maxLength} printable characters.` });
  }
  // Gemini has a shared quota, so it is kept for accounts.
  if (body.useAi && !req.user) {
    return res.status(401).json({ error: 'Sign in to ask Gemini for a second opinion.', code: 'aiNeedsSignIn' });
  }
  const [{ rows: agencies }, { rows: corridors }] = await Promise.all([
    pool.query('SELECT id, name, license_no, status FROM probashi_shield.agencies ORDER BY id'),
    pool.query(`SELECT id, country, max_legal_fee_bdt, min_expected_salary_bdt, max_expected_salary_bdt
                FROM probashi_shield.corridors ORDER BY id`),
  ]);
  const result = await checkMessage(text, { agencies, corridors, useAi: body.useAi === true });
  if (req.user) {
    await logAudit({
      actorId: req.user.id, targetUserId: req.user.id, action: 'SCAM_CHECK_RUN', entityType: 'user', entityId: req.user.id,
      details: { level: result.level, indicators: result.indicators.map(item => item.code), aiUsed: result.ai.used, aiStatus: result.ai.status },
    });
  } else {
    await countPublicCheck('scam', result.level);
  }
  return res.json(result);
});

module.exports = router;
