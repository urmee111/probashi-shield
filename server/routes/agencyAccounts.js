const express = require('express');
const { pool } = require('../db/pool');
const { inTransaction } = require('../db/transaction');
const { authenticate, requireRole, isRecordId } = require('../middleware/auth');
const { logAudit } = require('../services/auditLogger');
const { requestError, cleanText } = require('../services/safetyRecords');

// Agency representation: who may speak for a registry agency inside ProbashiShield. Approval is an
// administrator's review of the representative, recorded with how it was verified. It is not, and is never
// shown as, a government verification of the agency itself.
const router = express.Router();
router.use(authenticate);

const methods = new Set(['licence_document', 'registered_phone', 'registered_email', 'in_person']);
const requestKinds = new Set(['dispute', 'correction']);

// Representation needs an account of its own, so an agency login can never inherit a worker's records,
// reports or complaints.
async function workerRecordCount(db, userId) {
  const { rows: [{ count }] } = await db.query(
    `SELECT ((SELECT count(*) FROM probashi_shield.journeys WHERE worker_id = $1)
           + (SELECT count(*) FROM probashi_shield.documents WHERE worker_id = $1)
           + (SELECT count(*) FROM probashi_shield.risk_reports WHERE reporter_id = $1)
           + (SELECT count(*) FROM probashi_shield.complaints WHERE worker_id = $1))::int AS count`, [userId]);
  return count;
}

const accountFields = `aa.user_id, aa.agency_id, aa.status, aa.statement, aa.representation_method, aa.representation_notes,
  aa.decision_reason, aa.created_at, aa.decided_at, a.name AS agency_name, a.license_no, a.status AS registry_status`;

router.get('/me', async (req, res) => {
  const { rows: [account] } = await pool.query(
    `SELECT aa.agency_id, aa.status, aa.decision_reason, aa.created_at, aa.decided_at, a.name AS agency_name, a.license_no
     FROM probashi_shield.agency_accounts aa JOIN probashi_shield.agencies a ON a.id = aa.agency_id WHERE aa.user_id = $1`,
    [req.user.id]);
  return res.json({ account: account ?? null });
});

router.post('/request', requireRole('worker'), async (req, res) => {
  const { agencyId } = req.body ?? {};
  const statement = cleanText(req.body?.statement, 20, 1000);
  if (!isRecordId(agencyId) || !statement) {
    throw requestError(400, 'Choose the agency and describe your role there (20 to 1000 characters).', 'representationInput');
  }
  await inTransaction(async client => {
    await client.query('SELECT id FROM probashi_shield.users WHERE id = $1 FOR UPDATE', [req.user.id]);
    if (await workerRecordCount(client, req.user.id)) {
      throw requestError(409, 'Use a separate account with no journeys, documents, reports or complaints to represent an agency.', 'representationAccount');
    }
    const { rowCount: agencyExists } = await client.query('SELECT 1 FROM probashi_shield.agencies WHERE id = $1', [agencyId]);
    if (!agencyExists) throw requestError(422, 'Choose an agency from the directory.', 'representationInput');
    const { rowCount } = await client.query(
      `INSERT INTO probashi_shield.agency_accounts (user_id, agency_id, statement, status, verified)
       VALUES ($1, $2, $3, 'pending', false)
       ON CONFLICT (user_id) DO UPDATE SET agency_id = EXCLUDED.agency_id, statement = EXCLUDED.statement,
         status = 'pending', verified = false, representation_method = NULL, representation_notes = NULL,
         decision_reason = NULL, decided_at = NULL, verified_at = NULL, verified_by = NULL, created_at = now()
       WHERE probashi_shield.agency_accounts.status IN ('rejected', 'revoked')`,
      [req.user.id, agencyId, statement]);
    if (!rowCount) throw requestError(409, 'A representation request is already pending or approved.', 'representationExists');
    await logAudit({ actorId: req.user.id, targetUserId: req.user.id, action: 'AGENCY_REPRESENTATION_REQUESTED',
      entityType: 'agency', entityId: agencyId }, client);
  });
  return res.status(201).json({ status: 'pending' });
});

router.get('/', requireRole('admin'), async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT ${accountFields}, u.name AS user_name, u.email AS user_email
     FROM probashi_shield.agency_accounts aa JOIN probashi_shield.agencies a ON a.id = aa.agency_id
     JOIN probashi_shield.users u ON u.id = aa.user_id
     ORDER BY (aa.status = 'pending') DESC, aa.created_at DESC LIMIT 200`);
  return res.json({ accounts: rows });
});

// Locks the mapping and its user, and refuses any decision about the administrator's own account.
async function mappingFor(client, req, expected) {
  if (!isRecordId(req.params.userId)) throw requestError(400, 'Invalid account.', 'recordUnavailable');
  if (String(req.params.userId) === String(req.user.id)) {
    throw requestError(403, 'Administrators cannot decide on their own account.', 'representationSelf');
  }
  const { rows: [mapping] } = await client.query(
    `SELECT aa.user_id, aa.agency_id, aa.status, u.role FROM probashi_shield.agency_accounts aa
     JOIN probashi_shield.users u ON u.id = aa.user_id WHERE aa.user_id = $1 FOR UPDATE OF aa, u`, [req.params.userId]);
  if (!mapping) throw requestError(404, 'Request unavailable.', 'recordUnavailable');
  if (!expected.includes(mapping.status)) throw requestError(409, 'That decision is unavailable for this request.', 'representationState');
  return mapping;
}

function audit(client, req, mapping, action, details) {
  return logAudit({ actorId: req.user.id, targetUserId: mapping.user_id, action, entityType: 'agency',
    entityId: mapping.agency_id, details }, client);
}

router.post('/:userId/approve', requireRole('admin'), async (req, res) => {
  const method = req.body?.method;
  const notes = cleanText(req.body?.notes, 10, 1000);
  if (!methods.has(method) || !notes) {
    throw requestError(400, 'Record how representation was verified and add notes (10 to 1000 characters).', 'representationDecision');
  }
  await inTransaction(async client => {
    const mapping = await mappingFor(client, req, ['pending']);
    if (mapping.role !== 'worker') throw requestError(409, 'Only a standard account can become an agency representative.', 'representationAccount');
    if (await workerRecordCount(client, mapping.user_id)) {
      throw requestError(409, 'This account has worker records. Ask the representative to use a separate account.', 'representationAccount');
    }
    await client.query(
      `UPDATE probashi_shield.agency_accounts SET status = 'approved', verified = true, verified_at = now(), verified_by = $2,
         decided_at = now(), representation_method = $3, representation_notes = $4, decision_reason = NULL WHERE user_id = $1`,
      [mapping.user_id, req.user.id, method, notes]);
    await client.query("UPDATE probashi_shield.users SET role = 'agency' WHERE id = $1", [mapping.user_id]);
    await audit(client, req, mapping, 'AGENCY_REPRESENTATION_APPROVED', { method, notes });
  });
  return res.json({ status: 'approved' });
});

async function close(req, res, { from, to, action }) {
  const reason = cleanText(req.body?.reason, 10, 500);
  if (!reason) throw requestError(400, 'Add a reason (10 to 500 characters).', 'representationDecision');
  await inTransaction(async client => {
    const mapping = await mappingFor(client, req, from);
    await client.query(
      `UPDATE probashi_shield.agency_accounts SET status = $2, verified = false, decided_at = now(), decision_reason = $3
       WHERE user_id = $1`, [mapping.user_id, to, reason]);
    // A revoked representative keeps a standard account and loses every agency permission at once.
    if (mapping.role === 'agency') await client.query("UPDATE probashi_shield.users SET role = 'worker' WHERE id = $1", [mapping.user_id]);
    await audit(client, req, mapping, action, { reason });
  });
  return res.json({ status: to });
}

router.post('/:userId/reject', requireRole('admin'), (req, res) => close(req, res,
  { from: ['pending'], to: 'rejected', action: 'AGENCY_REPRESENTATION_REJECTED' }));
router.post('/:userId/revoke', requireRole('admin'), (req, res) => close(req, res,
  { from: ['approved'], to: 'revoked', action: 'AGENCY_REPRESENTATION_REVOKED' }));

// Dispute and correction requests. A verified agency sees and files its own; administrators answer them.
router.get('/requests', requireRole('agency', 'admin'), async (req, res) => {
  const admin = req.user.role === 'admin';
  const { rows } = await pool.query(
    `SELECT r.id, r.kind, r.message, r.status, r.response, r.created_at, r.responded_at, a.name AS agency_name
     FROM probashi_shield.agency_requests r JOIN probashi_shield.agencies a ON a.id = r.agency_id
     ${admin ? '' : `WHERE r.agency_id = (SELECT agency_id FROM probashi_shield.agency_accounts
                                            WHERE user_id = $1 AND verified = true)`}
     ORDER BY (r.status = 'open') DESC, r.id DESC LIMIT 200`, admin ? [] : [req.user.id]);
  return res.json({ requests: rows });
});

router.post('/requests', requireRole('agency'), async (req, res) => {
  const { kind } = req.body ?? {};
  const message = cleanText(req.body?.message, 10, 2000);
  if (!requestKinds.has(kind) || !message) {
    throw requestError(400, 'Choose dispute or correction and write 10 to 2000 characters.', 'agencyRequestInput');
  }
  const id = await inTransaction(async client => {
    const { rows: [account] } = await client.query(
      'SELECT agency_id FROM probashi_shield.agency_accounts WHERE user_id = $1 AND verified = true FOR SHARE', [req.user.id]);
    if (!account) throw requestError(404, 'Agency account unavailable.', 'recordUnavailable');
    const { rows: [{ count }] } = await client.query(
      `SELECT count(*)::int FROM probashi_shield.agency_requests WHERE agency_id = $1 AND created_at > now() - interval '24 hours'`,
      [account.agency_id]);
    if (count >= 5) throw requestError(429, 'Daily request limit reached.', 'agencyRequestLimit');
    const { rows: [created] } = await client.query(
      `INSERT INTO probashi_shield.agency_requests (agency_id, requested_by, kind, message) VALUES ($1, $2, $3, $4) RETURNING id`,
      [account.agency_id, req.user.id, kind, message]);
    await logAudit({ actorId: req.user.id, action: 'AGENCY_REQUEST_SUBMITTED', entityType: 'agency', entityId: account.agency_id,
      details: { requestId: created.id, kind } }, client);
    return created.id;
  });
  return res.status(201).json({ id });
});

router.patch('/requests/:id', requireRole('admin'), async (req, res) => {
  const response = cleanText(req.body?.response, 5, 2000);
  if (!isRecordId(req.params.id) || !response) throw requestError(400, 'Write a reply (5 to 2000 characters).', 'agencyRequestInput');
  const { rows: [answered] } = await pool.query(
    `UPDATE probashi_shield.agency_requests SET status = 'answered', response = $2, responded_by = $3, responded_at = now()
     WHERE id = $1 AND status = 'open' RETURNING id, agency_id`, [req.params.id, response, req.user.id]);
  if (!answered) throw requestError(404, 'Open request unavailable.', 'recordUnavailable');
  await logAudit({ actorId: req.user.id, action: 'AGENCY_REQUEST_ANSWERED', entityType: 'agency', entityId: answered.agency_id,
    details: { requestId: answered.id } });
  return res.json({ status: 'answered' });
});

module.exports = router;
