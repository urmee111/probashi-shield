const { randomUUID } = require('node:crypto');
const express = require('express');
const { pool } = require('../db/pool');
const { inTransaction } = require('../db/transaction');
const { authenticate, requireRole, isRecordId } = require('../middleware/auth');
const { logAudit } = require('../services/auditLogger');
const { requestError, cleanText, evidenceLimit, parseEvidence, addEvidence, downloadEvidence } = require('../services/safetyRecords');

const router = express.Router();
router.use(authenticate, requireRole('worker', 'admin', 'caseworker'));
const staff = requireRole('admin', 'caseworker');
const transitions = new Map([
  ['submitted', ['under_review']], ['under_review', ['action_required', 'resolved', 'rejected']],
  ['action_required', ['under_review', 'resolved', 'rejected']], ['resolved', []], ['rejected', []],
]);
const timelineActions = ['CASE_SUBMITTED', 'CASE_ASSIGNED', 'CASE_STATUS_CHANGED', 'CASE_WORKER_RESPONSE',
  'CASE_EVIDENCE_ADDED', 'CASE_EVIDENCE_REMOVED', 'CASE_JOURNEY_ROLLBACK_ALERT'];
const fields = 'id, tracking_id, subject, description, findings, status, assigned_to, created_at';
const scope = `($2 = 'admin' OR ($2 = 'caseworker' AND assigned_to = $1) OR ($2 = 'worker' AND worker_id = $1))`;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function snapshot(report) {
  return {
    feeVerdict: ['Green', 'Amber', 'Red'].includes(report?.feeVerdict) ? report.feeVerdict : null,
    mismatchCount: Array.isArray(report?.mismatches) ? report.mismatches.length : 0,
    needsConfirmation: report?.needsConfirmation === true,
  };
}

function logCase(client, req, record, action, details) {
  return logAudit({ actorId: req.user.id, targetUserId: record.worker_id, action,
    entityType: 'complaint', entityId: record.id, details }, client);
}

async function caseFor(db, req, lock = false) {
  if (!uuidPattern.test(req.params.tracking)) throw requestError(400, 'Invalid tracking ID.', 'recordUnavailable');
  const { rows: [record] } = await db.query(
    `SELECT ${fields}, worker_id FROM probashi_shield.complaints WHERE ${scope} AND tracking_id = $3
     ${lock ? 'FOR UPDATE' : ''}`,
    [req.user.id, req.user.role, req.params.tracking],
  );
  if (!record) throw requestError(404, 'Complaint unavailable.', 'recordUnavailable');
  return record;
}

router.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT tracking_id, subject, status, created_at FROM probashi_shield.complaints
     WHERE ${scope} ORDER BY id DESC LIMIT 100`, [req.user.id, req.user.role],
  );
  return res.json({ complaints: rows });
});

router.get('/caseworkers', requireRole('admin'), async (_req, res) => {
  const { rows } = await pool.query("SELECT id, name FROM probashi_shield.users WHERE role = 'caseworker' ORDER BY name, id");
  return res.json({ caseworkers: rows });
});

// Caseworker inbox. Only notifications for complaints still assigned to this caseworker are shown, so a
// reassigned case leaves the previous caseworker's inbox.
const inboxScope = `n.caseworker_id = $1 AND c.assigned_to = $1`;

router.get('/notifications', requireRole('caseworker'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT n.id, n.kind, n.details, n.created_at, n.read_at, c.tracking_id, c.subject, c.status AS complaint_status
     FROM probashi_shield.caseworker_notifications n JOIN probashi_shield.complaints c ON c.id = n.complaint_id
     WHERE ${inboxScope} ORDER BY n.id DESC LIMIT 100`, [req.user.id],
  );
  const { rows: [{ unread }] } = await pool.query(
    `SELECT count(*)::int AS unread FROM probashi_shield.caseworker_notifications n
     JOIN probashi_shield.complaints c ON c.id = n.complaint_id WHERE ${inboxScope} AND n.read_at IS NULL`, [req.user.id],
  );
  return res.json({ notifications: rows, unread });
});

router.patch('/notifications/:id', requireRole('caseworker'), async (req, res) => {
  const { read } = req.body ?? {};
  if (!isRecordId(req.params.id) || typeof read !== 'boolean') {
    throw requestError(400, 'Send read: true or false for a notification.', 'notificationInput');
  }
  const { rows: [notification] } = await pool.query(
    `UPDATE probashi_shield.caseworker_notifications n
     SET read_at = CASE WHEN $3 THEN coalesce(n.read_at, now()) END
     FROM probashi_shield.complaints c
     WHERE n.id = $2 AND c.id = n.complaint_id AND ${inboxScope} RETURNING n.id, n.read_at`,
    [req.user.id, req.params.id, read],
  );
  if (!notification) throw requestError(404, 'Notification unavailable.', 'recordUnavailable');
  return res.json({ notification });
});

router.post('/notifications/read-all', requireRole('caseworker'), async (req, res) => {
  const { rowCount } = await pool.query(
    `UPDATE probashi_shield.caseworker_notifications n SET read_at = now()
     FROM probashi_shield.complaints c
     WHERE c.id = n.complaint_id AND ${inboxScope} AND n.read_at IS NULL`, [req.user.id],
  );
  return res.json({ marked: rowCount });
});

router.post('/', requireRole('worker'), async (req, res) => {
  const { subject: rawSubject, description: rawDescription, auditId } = req.body ?? {};
  const subject = cleanText(rawSubject, 5, 120);
  const description = cleanText(rawDescription, 10, 3000);
  if (!subject || !description || (auditId != null && !isRecordId(auditId))) {
    throw requestError(400, 'Enter a subject (5–120 characters) and description (10–3000 characters).', 'caseInput');
  }
  const trackingId = await inTransaction(async client => {
    await client.query('SELECT id FROM probashi_shield.users WHERE id = $1 FOR UPDATE', [req.user.id]);
    const { rows: [{ count }] } = await client.query(
      `SELECT count(*)::int FROM probashi_shield.complaints WHERE worker_id = $1 AND created_at > now() - interval '24 hours'`,
      [req.user.id],
    );
    if (count >= 5) throw requestError(429, 'Daily complaint limit reached.', 'caseLimit');
    let findings = null;
    if (auditId != null) {
      const { rows: [audit] } = await client.query(
        `SELECT ac.details FROM probashi_shield.audit_checks ac JOIN probashi_shield.documents d ON d.id = ac.document_id
         WHERE ac.id = $1 AND d.worker_id = $2 AND ac.check_type = 'document_forensics' FOR KEY SHARE OF ac`,
        [auditId, req.user.id],
      );
      if (!audit) throw requestError(404, 'Audit unavailable.', 'auditUnavailable');
      findings = snapshot(audit.details);
    }
    const id = randomUUID();
    const { rows: [record] } = await client.query(
      `INSERT INTO probashi_shield.complaints (tracking_id, worker_id, source_audit_id, findings, subject, description)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, worker_id`,
      [id, req.user.id, auditId ?? null, findings, subject, description],
    );
    await logCase(client, req, record, 'CASE_SUBMITTED', { to: 'submitted', fromAudit: findings !== null });
    return id;
  });
  return res.status(201).json({ trackingId });
});

async function timeline(db, id, privateAssignments) {
  const { rows } = await db.query(
    `SELECT id, action, ${privateAssignments ? "details - 'fromAssignee' - 'toAssignee' AS details" : 'details'}, created_at
     FROM probashi_shield.audit_logs
     WHERE entity_type = 'complaint' AND entity_id = $1 AND action = ANY($2::text[])
     ORDER BY id`, [id, timelineActions],
  );
  return rows;
}

// Reads take no row lock, so viewing a case never waits on (or blocks) an update to it.
router.get('/:tracking', async (req, res) => {
  const result = await inTransaction(async client => {
    const { id, worker_id: _worker, ...complaint } = await caseFor(client, req);
    const { rows: evidence } = await client.query(
      'SELECT id, extension, created_at FROM probashi_shield.safety_evidence WHERE complaint_id = $1 ORDER BY id', [id],
    );
    return { complaint, timeline: await timeline(client, id, req.user.role === 'worker'), evidence };
  });
  if (req.user.role === 'worker') delete result.complaint.assigned_to;
  return res.json(result);
});

router.patch('/:tracking/assignment', requireRole('admin'), async (req, res) => {
  const { assignee } = req.body ?? {};
  if (assignee !== null && !isRecordId(assignee)) throw requestError(400, 'Choose an eligible caseworker.', 'caseAssignee');
  await inTransaction(async client => {
    const record = await caseFor(client, req, true);
    if (String(record.assigned_to) === String(assignee)) return;
    if (assignee !== null) {
      const { rowCount } = await client.query("SELECT id FROM probashi_shield.users WHERE id = $1 AND role = 'caseworker'", [assignee]);
      if (!rowCount) throw requestError(422, 'Choose an eligible caseworker.', 'caseAssignee');
    }
    await client.query('UPDATE probashi_shield.complaints SET assigned_to = $2 WHERE id = $1', [record.id, assignee]);
    await logCase(client, req, record, 'CASE_ASSIGNED', { assigned: assignee !== null,
      fromAssignee: record.assigned_to, toAssignee: assignee });
  });
  return res.json({ assigned: assignee !== null });
});

router.patch('/:tracking/status', staff, async (req, res) => {
  const { status, message: raw } = req.body ?? {};
  const message = cleanText(raw, 5, 1000);
  if (!transitions.has(status) || !message) throw requestError(400, 'Choose a status and add a message for the worker.', 'caseUpdate');
  await inTransaction(async client => {
    const record = await caseFor(client, req, true);
    if (!transitions.get(record.status).includes(status)) throw requestError(409, 'That status change is unavailable.', 'caseTransition');
    await client.query('UPDATE probashi_shield.complaints SET status = $2 WHERE id = $1', [record.id, status]);
    await logCase(client, req, record, 'CASE_STATUS_CHANGED', { from: record.status, to: status, message });
  });
  return res.json({ status });
});

router.post('/:tracking/response', requireRole('worker'), async (req, res) => {
  const message = cleanText(req.body?.message, 5, 1000);
  if (!message) throw requestError(400, 'Enter a response (5–1000 characters).', 'caseResponse');
  await inTransaction(async client => {
    const record = await caseFor(client, req, true);
    if (record.status !== 'action_required') throw requestError(409, 'This complaint is not waiting for a response.', 'caseTransition');
    await client.query("UPDATE probashi_shield.complaints SET status = 'under_review' WHERE id = $1", [record.id]);
    await logCase(client, req, record, 'CASE_WORKER_RESPONSE', { from: record.status, to: 'under_review', message });
  });
  return res.status(201).json({ status: 'under_review' });
});

router.post('/:tracking/evidence', requireRole('worker'), evidenceLimit, parseEvidence, async (req, res) => {
  const evidence = await inTransaction(async client => {
    const record = await caseFor(client, req, true);
    if (!transitions.get(record.status).length) throw requestError(409, 'This complaint is closed.', 'caseTransition');
    const evidence = await addEvidence(client, 'complaint_id', record.id, req.evidence);
    await logCase(client, req, record, 'CASE_EVIDENCE_ADDED', { evidenceId: evidence.id });
    return evidence;
  });
  return res.status(201).json(evidence);
});

router.get('/:tracking/evidence/:fileId', async (req, res) => {
  if (!isRecordId(req.params.fileId)) throw requestError(400, 'Invalid evidence identifier.');
  const evidence = await inTransaction(async client => {
    const record = await caseFor(client, req);
    const { rows: [evidence] } = await client.query(
      'SELECT id, extension, content FROM probashi_shield.safety_evidence WHERE id = $1 AND complaint_id = $2',
      [req.params.fileId, record.id],
    );
    if (!evidence) throw requestError(404, 'Evidence unavailable.', 'recordUnavailable');
    await logCase(client, req, record, 'CASE_EVIDENCE_DOWNLOADED', { evidenceId: evidence.id });
    return evidence;
  });
  return downloadEvidence(res, evidence);
});

router.delete('/:tracking/evidence/:fileId', requireRole('worker'), async (req, res) => {
  if (!isRecordId(req.params.fileId)) throw requestError(400, 'Invalid evidence identifier.');
  await inTransaction(async client => {
    const record = await caseFor(client, req, true);
    const { rows: [removed] } = await client.query(
      'DELETE FROM probashi_shield.safety_evidence WHERE id = $1 AND complaint_id = $2 RETURNING id',
      [req.params.fileId, record.id],
    );
    if (!removed) throw requestError(404, 'Evidence unavailable.', 'recordUnavailable');
    await logCase(client, req, record, 'CASE_EVIDENCE_REMOVED', { evidenceId: removed.id });
  });
  return res.status(204).end();
});

module.exports = router;
