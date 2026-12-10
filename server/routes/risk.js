const express = require('express');
const { pool } = require('../db/pool');
const { inTransaction } = require('../db/transaction');
const { authenticate, requireRole, isRecordId } = require('../middleware/auth');
const { logAudit } = require('../services/auditLogger');
const { requestError, cleanText, evidenceLimit, parseEvidence, addEvidence, downloadEvidence } = require('../services/safetyRecords');
const { reviewedSignals } = require('../services/agencyRisk');

const router = express.Router();
router.use(authenticate, requireRole('worker', 'admin', 'agency'));
const visas = new Set(['work', 'visit', 'student', 'other', 'unknown']);
const patterns = new Set(['overcharge', 'fake_documents', 'contract_switch', 'passport_retention', 'other']);

const fields = `r.id, r.agency_id, r.corridor_id, r.visa_category, r.pattern, r.narrative, r.status, r.created_at,
   a.name AS agency_name, c.country,
   ARRAY(SELECT e.id FROM probashi_shield.safety_evidence e WHERE e.report_id = r.id ORDER BY e.id) AS attachments`;
const joins = `FROM probashi_shield.risk_reports r JOIN probashi_shield.agencies a ON a.id = r.agency_id
   JOIN probashi_shield.corridors c ON c.id = r.corridor_id`;

// A verified agency account sees only what the public directory already publishes about its own agency:
// corroborated patterns that passed the two-reporter, two-file threshold, as counts. It never receives a
// report, narrative, reporter, timestamp, identifier or evidence file, whatever the report's status.
async function agencySignals(userId) {
  const { rows: [account] } = await pool.query(
    `SELECT a.id, a.name, a.license_no, a.status FROM probashi_shield.agency_accounts aa
     JOIN probashi_shield.agencies a ON a.id = aa.agency_id WHERE aa.user_id = $1 AND aa.verified = true`,
    [userId],
  );
  if (!account) throw requestError(404, 'Agency account unavailable.', 'recordUnavailable');
  const signals = (await reviewedSignals(pool))
    .filter(signal => String(signal.agency_id) === String(account.id))
    .map(({ country, visa_category: visaCategory, pattern, report_count: reportCount }) => ({
      country, visaCategory, pattern, reportCount,
    }));
  return { agency: { name: account.name, licenseNo: account.license_no, registryStatus: account.status }, signals };
}

router.get('/', async (req, res) => {
  const admin = req.user.role === 'admin';
  if (req.user.role === 'agency') return res.json(await agencySignals(req.user.id));
  const { rows } = await pool.query(
    `SELECT ${fields} ${admin ? `, (SELECT count(*)::int FROM probashi_shield.risk_reports sibling
       WHERE (sibling.agency_id, sibling.corridor_id, sibling.visa_category, sibling.pattern) =
             (r.agency_id, r.corridor_id, r.visa_category, r.pattern)) AS related_count` : ''}
     ${joins}
     ${admin ? '' : 'WHERE r.reporter_id = $1'}
     ORDER BY ${admin ? "(r.status = 'pending') DESC," : ''} r.id DESC LIMIT 100`,
    admin ? [] : [req.user.id],
  );
  return res.json({ reports: rows });
});

router.post('/', requireRole('worker'), async (req, res) => {
  const { agencyId, corridorId, visaCategory, pattern, narrative: input } = req.body ?? {};
  const narrative = cleanText(input, 10, 2000);
  if (!isRecordId(agencyId) || !isRecordId(corridorId) || !visas.has(visaCategory) || !patterns.has(pattern) || !narrative) {
    throw requestError(400, 'Choose an agency, destination, visa category and pattern. Add 10 to 2000 characters.', 'reportInput');
  }
  const id = await inTransaction(async client => {
    await client.query('SELECT id FROM probashi_shield.users WHERE id = $1 FOR UPDATE', [req.user.id]);
    const { rows: [limits] } = await client.query(
      `SELECT count(*)::int AS recent,
              coalesce(bool_or((agency_id, corridor_id, visa_category, pattern) = ($2, $3, $4, $5)), false) AS duplicate
       FROM probashi_shield.risk_reports WHERE reporter_id = $1 AND created_at > now() - interval '24 hours'`,
      [req.user.id, agencyId, corridorId, visaCategory, pattern],
    );
    if (limits.duplicate) throw requestError(409, 'You already reported this pattern today.', 'reportDuplicate');
    if (limits.recent >= 5) throw requestError(429, 'Daily reporting limit reached.', 'reportLimit');
    const { rows } = await client.query(
      `INSERT INTO probashi_shield.risk_reports (reporter_id, agency_id, corridor_id, visa_category, pattern, narrative)
       SELECT $1, a.id, c.id, $4, $5, $6 FROM probashi_shield.agencies a CROSS JOIN probashi_shield.corridors c
       WHERE a.id = $2 AND c.id = $3 RETURNING id`,
      [req.user.id, agencyId, corridorId, visaCategory, pattern, narrative],
    );
    if (!rows[0]) throw requestError(422, 'Select an agency and destination from the directory.', 'reportInput');
    await logAudit({ actorId: req.user.id, action: 'RISK_REPORT_SUBMITTED', entityType: 'risk_report', entityId: rows[0].id }, client);
    return rows[0].id;
  });
  return res.status(201).json({ id });
});

async function reportFor(db, req, lock = false) {
  if (!isRecordId(req.params.id)) throw requestError(400, 'Invalid report identifier.');
  const { rows } = await db.query(
    `SELECT id, status FROM probashi_shield.risk_reports WHERE id = $1 AND ($2 OR reporter_id = $3)
     ${lock ? 'FOR UPDATE' : ''}`,
    [req.params.id, req.user.role === 'admin', req.user.id],
  );
  if (!rows[0]) throw requestError(404, 'Report unavailable.', 'recordUnavailable');
  return rows[0];
}

router.patch('/:id', requireRole('admin'), async (req, res) => {
  const { status, reason: input } = req.body ?? {};
  const reason = cleanText(input, 10, 500);
  if (!['pending', 'corroborated', 'dismissed'].includes(status) || !reason) {
    throw requestError(400, 'Choose a review outcome and add a reason (10 to 500 characters).', 'reviewInput');
  }
  await inTransaction(async client => {
    const report = await reportFor(client, req, true);
    if (report.status === status) throw requestError(409, 'This review outcome is already recorded.', 'reviewConflict');
    if (status === 'corroborated') {
      const { rowCount } = await client.query('SELECT 1 FROM probashi_shield.safety_evidence WHERE report_id = $1 LIMIT 1', [report.id]);
      if (!rowCount) throw requestError(409, 'Corroboration requires attached evidence.', 'reviewEvidence');
    }
    await client.query('UPDATE probashi_shield.risk_reports SET status = $2 WHERE id = $1', [report.id, status]);
    await logAudit({ actorId: req.user.id, action: 'RISK_REPORT_REVIEWED', entityType: 'risk_report', entityId: report.id,
      details: { from: report.status, to: status, reason } }, client);
  });
  return res.json({ status });
});

router.post('/:id/evidence', requireRole('worker'), evidenceLimit, parseEvidence, async (req, res) => {
  const evidence = await inTransaction(async client => {
    const report = await reportFor(client, req, true);
    if (report.status !== 'pending') throw requestError(409, 'Evidence can only be added while the report is pending.', 'reportClosed');
    const evidence = await addEvidence(client, 'report_id', report.id, req.evidence);
    await logAudit({ actorId: req.user.id, action: 'RISK_EVIDENCE_ADDED', entityType: 'risk_report', entityId: report.id,
      details: { evidenceId: evidence.id } }, client);
    return evidence;
  });
  return res.status(201).json(evidence);
});

router.get('/:id/evidence/:fileId', requireRole('worker', 'admin'), async (req, res) => {
  if (!isRecordId(req.params.fileId)) throw requestError(400, 'Invalid evidence identifier.');
  const evidence = await inTransaction(async client => {
    const report = await reportFor(client, req, true);
    const { rows: [evidence] } = await client.query(
      'SELECT id, extension, content FROM probashi_shield.safety_evidence WHERE id = $1 AND report_id = $2',
      [req.params.fileId, report.id],
    );
    if (!evidence) throw requestError(404, 'Evidence unavailable.', 'recordUnavailable');
    await logAudit({ actorId: req.user.id, action: 'RISK_EVIDENCE_DOWNLOADED', entityType: 'risk_report', entityId: report.id,
      details: { evidenceId: evidence.id } }, client);
    return evidence;
  });
  return downloadEvidence(res, evidence);
});

router.delete('/:id/evidence/:fileId', requireRole('worker'), async (req, res) => {
  if (!isRecordId(req.params.fileId)) throw requestError(400, 'Invalid evidence identifier.');
  await inTransaction(async client => {
    const report = await reportFor(client, req, true);
    const { rows: [removed] } = await client.query(
      'DELETE FROM probashi_shield.safety_evidence WHERE id = $1 AND report_id = $2 RETURNING id',
      [req.params.fileId, report.id],
    );
    if (!removed) throw requestError(404, 'Evidence unavailable.', 'recordUnavailable');
    await logAudit({ actorId: req.user.id, action: 'RISK_EVIDENCE_REMOVED', entityType: 'risk_report', entityId: report.id,
      details: { evidenceId: removed.id } }, client);
    if (report.status === 'corroborated') {
      await client.query("UPDATE probashi_shield.risk_reports SET status = 'pending' WHERE id = $1", [report.id]);
      await logAudit({ action: 'RISK_REPORT_REVIEWED', entityType: 'risk_report', entityId: report.id,
        details: { from: report.status, to: 'pending', reason: 'Evidence withdrawn by reporter.' } }, client);
    }
  });
  return res.status(204).end();
});

module.exports = router;
