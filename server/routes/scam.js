const express = require('express');
const { pool } = require('../db/pool');
const { authenticate } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');
const { logAudit } = require('../services/auditLogger');
const { checkMessage, maxLength, minLength } = require('../services/scamDetector');

const router = express.Router();

// Checks a pasted recruitment message. The message is never stored: the audit log records only that a check
// ran, its level, the indicator codes and whether AI was used.
router.post('/check', authenticate, rateLimit({ limit: 30, windowMs: 60_000, key: req => req.user.id }), async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const length = Array.from(text).length;
  if (Object.keys(body).some(key => key !== 'text' && key !== 'useAi') || (body.useAi !== undefined && typeof body.useAi !== 'boolean')) {
    return res.status(400).json({ error: 'Send text and, optionally, useAi (true or false).' });
  }
  if (length < minLength || length > maxLength || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    return res.status(400).json({ error: `text must contain ${minLength} to ${maxLength} printable characters.` });
  }
  const [{ rows: agencies }, { rows: corridors }] = await Promise.all([
    pool.query('SELECT id, name, license_no, status FROM probashi_shield.agencies ORDER BY id'),
    pool.query(`SELECT id, country, max_legal_fee_bdt, min_expected_salary_bdt, max_expected_salary_bdt
                FROM probashi_shield.corridors ORDER BY id`),
  ]);
  const result = await checkMessage(text, { agencies, corridors, useAi: body.useAi === true });
  await logAudit({
    actorId: req.user.id, targetUserId: req.user.id, action: 'SCAM_CHECK_RUN', entityType: 'user', entityId: req.user.id,
    details: { level: result.level, indicators: result.indicators.map(item => item.code), aiUsed: result.ai.used, aiStatus: result.ai.status },
  });
  return res.json(result);
});

module.exports = router;
