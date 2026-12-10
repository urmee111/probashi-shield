const { randomBytes } = require('node:crypto');
const express = require('express');
const { pool } = require('../db/pool');
const { inTransaction } = require('../db/transaction');
const { authenticate, requireRole, isRecordId } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');
const { normalizeEmail } = require('./auth');
const { logAudit } = require('../services/auditLogger');
const { requestError, digest } = require('../services/safetyRecords');

const router = express.Router();
router.use(authenticate, requireRole('worker', 'nominee'));
const workerOnly = requireRole('worker');
const invitationLimit = rateLimit({ limit: 20, windowMs: 15 * 60 * 1000, key: req => req.user.id });

async function ownedJourney(db, req) {
  if (!isRecordId(req.params.id)) throw requestError(400, 'Invalid journey identifier.');
  const { rows } = await db.query(
    'SELECT id FROM probashi_shield.journeys WHERE id = $1 AND worker_id = $2 FOR UPDATE', [req.params.id, req.user.id],
  );
  if (!rows[0]) throw requestError(404, 'Journey unavailable.', 'recordUnavailable');
  return rows[0].id;
}

router.get('/', async (req, res) => {
  const [{ rows: shared }, { rows: owned }] = await Promise.all([
    pool.query(
      `SELECT j.id, c.country, j.overall_status,
         (SELECT json_agg(json_build_object('step_order', s.step_order, 'step_name', s.step_name, 'status', s.status)
                          ORDER BY s.step_order) FROM probashi_shield.journey_steps s WHERE s.journey_id = j.id) AS steps,
         (SELECT max(l.created_at) FROM probashi_shield.audit_logs l WHERE l.entity_type = 'journey'
          AND l.entity_id = j.id AND l.target_user_id = consent.nominee_id AND l.action = 'NOMINEE_ALERT_DISPATCHED'
          AND l.created_at >= consent.accepted_at) AS updated_since_consent
       FROM probashi_shield.journey_consents consent JOIN probashi_shield.journeys j ON j.id = consent.journey_id
       JOIN probashi_shield.corridors c ON c.id = j.corridor_id
       WHERE consent.nominee_id = $1 AND consent.revoked_at IS NULL ORDER BY j.id DESC LIMIT 100`, [req.user.id],
    ),
    pool.query(
      `SELECT j.id, c.country, consent.invite_email, consent.expires_at, CASE
         WHEN consent.journey_id IS NULL THEN 'private'
         WHEN consent.revoked_at IS NOT NULL THEN 'revoked'
         WHEN consent.accepted_at IS NOT NULL THEN 'accepted'
         WHEN consent.expires_at <= now() THEN 'expired'
         ELSE 'pending' END AS status
       FROM probashi_shield.journeys j JOIN probashi_shield.corridors c ON c.id = j.corridor_id
       LEFT JOIN probashi_shield.journey_consents consent ON consent.journey_id = j.id
       WHERE j.worker_id = $1 ORDER BY j.id DESC LIMIT 100`, [req.user.id],
    ),
  ]);
  return res.json({ shared, owned });
});

router.post('/accept', invitationLimit, async (req, res) => {
  const raw = req.body?.code;
  if (typeof raw !== 'string' || !/^[0-9a-f]{48}$/i.test(raw.trim())) {
    throw requestError(400, 'Enter a valid invitation code.', 'inviteCode');
  }
  const hash = digest(raw.trim().toLowerCase());
  await inTransaction(async client => {
    const email = req.user.email.toLowerCase();
    const { rows: [invite] } = await client.query(
      `SELECT journey_id FROM probashi_shield.journey_consents WHERE invite_hash = $1 AND invite_email = $2
       AND revoked_at IS NULL AND expires_at > now()`, [hash, email],
    );
    if (!invite) throw requestError(404, 'Invitation unavailable for this account.', 'inviteUnavailable');
    const { rows: [journey] } = await client.query(
      'SELECT worker_id FROM probashi_shield.journeys WHERE id = $1 FOR UPDATE', [invite.journey_id],
    );
    if (!journey || String(journey.worker_id) === String(req.user.id)) {
      throw requestError(404, 'Invitation unavailable for this account.', 'inviteUnavailable');
    }
    const { rowCount } = await client.query(
      `UPDATE probashi_shield.journey_consents SET nominee_id = $4, accepted_at = clock_timestamp(), invite_hash = NULL
       WHERE journey_id = $1 AND invite_hash = $2 AND invite_email = $3 AND revoked_at IS NULL AND expires_at > clock_timestamp()`,
      [invite.journey_id, hash, email, req.user.id],
    );
    if (!rowCount) throw requestError(404, 'Invitation unavailable for this account.', 'inviteUnavailable');
    await logAudit({ actorId: req.user.id, targetUserId: journey.worker_id, action: 'NOMINEE_CONSENT_ACCEPTED',
      entityType: 'journey', entityId: invite.journey_id }, client);
  });
  return res.json({ accepted: true });
});

router.post('/:id/invite', workerOnly, invitationLimit, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!email || email === req.user.email.toLowerCase() || req.body?.consent !== true) {
    throw requestError(400, 'Enter a different email and consent to share this journey.', 'inviteConsent');
  }
  const code = randomBytes(24).toString('hex');
  const expiresAt = await inTransaction(async client => {
    const id = await ownedJourney(client, req);
    const { rows: [current] } = await client.query(
      `SELECT nominee_id, (revoked_at IS NULL AND accepted_at IS NOT NULL) AS active
       FROM probashi_shield.journey_consents WHERE journey_id = $1`, [id],
    );
    if (current?.active) throw requestError(409, 'Revoke existing access before inviting another person.', 'inviteActive');
    const { rows: [record] } = await client.query(
      `INSERT INTO probashi_shield.journey_consents (journey_id, invite_email, invite_hash, expires_at)
       VALUES ($1, $2, $3, now() + interval '2 days') ON CONFLICT (journey_id) DO UPDATE SET
       invite_email = excluded.invite_email, invite_hash = excluded.invite_hash, expires_at = excluded.expires_at,
       nominee_id = NULL, accepted_at = NULL, revoked_at = NULL RETURNING expires_at`, [id, email, digest(code)],
    );
    await logAudit({ actorId: req.user.id, action: 'NOMINEE_CONSENT_INVITED', entityType: 'journey', entityId: id,
      details: { scope: 'journey_stage_progress', expiresAt: record.expires_at, replacedInvitation: Boolean(current) } }, client);
    return record.expires_at;
  });
  return res.status(201).json({ code, expiresAt });
});

router.delete('/:id/invite', workerOnly, async (req, res) => {
  await inTransaction(async client => {
    const id = await ownedJourney(client, req);
    const { rows } = await client.query(
      `UPDATE probashi_shield.journey_consents SET revoked_at = clock_timestamp(), invite_hash = NULL
       WHERE journey_id = $1 AND revoked_at IS NULL RETURNING nominee_id`, [id],
    );
    if (rows[0]) await logAudit({ actorId: req.user.id, targetUserId: rows[0].nominee_id,
      action: 'NOMINEE_CONSENT_REVOKED', entityType: 'journey', entityId: id }, client);
  });
  return res.status(204).end();
});

module.exports = router;
