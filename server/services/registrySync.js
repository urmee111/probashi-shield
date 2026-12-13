// Applies one RAIMS registry snapshot: records it, stores the licences, logs what changed since the last good
// snapshot, and brings every directory agency with an official licence in line with the registry, which runs
// the threat response on its journeys. All in the caller's transaction: a failure keeps the last good data.
const crypto = require('node:crypto');
const { SOURCE_URL, parseRegistryHtml, countByStatus } = require('./raimsRegistry');
const { assessLicence, findOfficialLicence } = require('./agencyRegistry');
const { changeAgencyStatus } = require('../routes/journeys');

const MIN_HOURS_BETWEEN_FETCHES = 20;
// A page that suddenly lists far fewer agencies is more likely broken than a mass cancellation.
const MAX_SHRINK = 0.2;

async function lastSnapshot(db, outcome) {
  const { rows: [row] } = await db.query(
    `SELECT id, fetched_at, outcome, agency_count, content_sha256 FROM probashi_shield.registry_snapshots
     WHERE source = 'raims' ${outcome ? 'AND outcome = $1' : ''} ORDER BY id DESC LIMIT 1`, outcome ? [outcome] : [],
  );
  return row || null;
}

// At most one fetch attempt a day, failed ones included, so a broken page is not retried in a loop.
async function fetchAllowed(db, now = new Date()) {
  const last = await lastSnapshot(db);
  return !last || now - new Date(last.fetched_at) >= MIN_HOURS_BETWEEN_FETCHES * 3600000;
}

async function recordFailure(db, { error, sourceUrl = SOURCE_URL, contentSha256 = null, fetchedAt = new Date() }) {
  const { rows: [row] } = await db.query(
    `INSERT INTO probashi_shield.registry_snapshots (source, source_url, fetched_at, outcome, content_sha256, error)
     VALUES ('raims', $1, $2, 'failed', $3, $4) RETURNING id`,
    [sourceUrl, fetchedAt, contentSha256, String(error.message || error).slice(0, 500)],
  );
  return row.id;
}

function diffLicences(previous, agencies) {
  const changes = [];
  const current = new Set();
  for (const a of agencies) {
    current.add(a.licenceNo);
    const before = previous.get(a.licenceNo);
    if (!before) changes.push({ licenceNo: a.licenceNo, change: 'added', toStatus: a.status, toValidUntil: a.validUntil });
    else if (before.status !== a.status || before.valid_until !== a.validUntil) {
      changes.push({ licenceNo: a.licenceNo, change: 'changed', fromStatus: before.status, toStatus: a.status,
        fromValidUntil: before.valid_until, toValidUntil: a.validUntil });
    }
  }
  for (const [licenceNo, before] of previous) {
    if (!current.has(licenceNo) && before.status !== 'Not listed') {
      changes.push({ licenceNo, change: 'removed', fromStatus: before.status, toStatus: 'Not listed',
        fromValidUntil: before.valid_until, toValidUntil: before.valid_until });
    }
  }
  return changes;
}

// The registry may lower a verified agency, and may restore one only when the registry itself lowered it.
// An administrator's own decision (for example flagging an agency) is never overridden.
async function reconcileAgencies(client, { snapshotId, sourceUrl, now }) {
  const { rows: agencies } = await client.query(
    `SELECT a.id, a.name, a.license_no, a.status,
            (SELECT source FROM probashi_shield.agency_status_events e WHERE e.agency_id = a.id ORDER BY id DESC LIMIT 1) AS last_source
     FROM probashi_shield.agencies a ORDER BY a.id`,
  );
  const responses = [];
  for (const agency of agencies) {
    const row = await findOfficialLicence(client, agency);
    if (!row) continue;
    const { directoryStatus, registryStatus, validUntil, expired } = assessLicence(row, now);
    const registryOwnsStatus = agency.status === 'verified' || agency.last_source === 'registry_sync';
    if (!registryOwnsStatus || agency.status === directoryStatus) continue;
    const reason = directoryStatus === 'verified'
      ? `BMET RAIMS public registry lists licence ${row.licence_no} as ${registryStatus}, valid until ${validUntil} (snapshot ${snapshotId}).`
      : `BMET RAIMS public registry lists licence ${row.licence_no} as ${registryStatus}${expired ? `, validity ended ${validUntil}` : ''} (snapshot ${snapshotId}).`;
    const result = await changeAgencyStatus(client, {
      agencyId: agency.id, status: directoryStatus, reason: reason.slice(0, 500), source: 'registry_sync', sourceUrl, now,
    });
    responses.push({ agencyId: String(agency.id), from: agency.status, to: directoryStatus, journeysAffected: result.event.journeysAffected });
  }
  return responses;
}

// snapshot: { html, sourceUrl, fetchedAt, contentSha256 } from fetchRegistry, or a stored page for a replay.
async function applySnapshot(client, snapshot, { now = new Date() } = {}) {
  const { agencies, errors } = parseRegistryHtml(snapshot.html);
  const lastGood = await lastSnapshot(client, 'ok');
  if (lastGood && agencies.length < lastGood.agency_count * (1 - MAX_SHRINK)) {
    throw new Error(`RAIMS page lists ${agencies.length} agencies, down from ${lastGood.agency_count}; treated as a broken page`);
  }
  const contentSha256 = snapshot.contentSha256 || crypto.createHash('sha256').update(snapshot.html).digest('hex');
  const { rows: [{ id: snapshotId }] } = await client.query(
    `INSERT INTO probashi_shield.registry_snapshots
       (source, source_url, fetched_at, outcome, content_sha256, agency_count, parse_error_count, status_counts)
     VALUES ('raims', $1, $2, 'ok', $3, $4, $5, $6) RETURNING id`,
    [snapshot.sourceUrl || SOURCE_URL, snapshot.fetchedAt || now, contentSha256, agencies.length, errors.length,
      JSON.stringify(countByStatus(agencies))],
  );

  const { rows } = await client.query(
    'SELECT licence_no, status, valid_until::text AS valid_until FROM probashi_shield.registry_licences FOR UPDATE',
  );
  // The first sync would list every licence as added; only later ones record real changes.
  const changes = lastGood ? diffLicences(new Map(rows.map(row => [row.licence_no, row])), agencies) : [];

  await client.query(
    `INSERT INTO probashi_shield.registry_licences (licence_no, name, status, valid_until, first_seen_snapshot_id, last_seen_snapshot_id)
     SELECT n, m, s, v::date, $5, $5 FROM unnest($1::text[], $2::text[], $3::text[], $4::text[]) AS t(n, m, s, v)
     ON CONFLICT (licence_no) DO UPDATE SET name = EXCLUDED.name, status = EXCLUDED.status,
       valid_until = EXCLUDED.valid_until, last_seen_snapshot_id = EXCLUDED.last_seen_snapshot_id`,
    [agencies.map(a => a.licenceNo), agencies.map(a => a.name), agencies.map(a => a.status), agencies.map(a => a.validUntil), snapshotId],
  );
  const removed = changes.filter(c => c.change === 'removed').map(c => c.licenceNo);
  if (removed.length) {
    await client.query(
      "UPDATE probashi_shield.registry_licences SET status = 'Not listed' WHERE licence_no = ANY($1::text[])", [removed],
    );
  }
  if (changes.length) {
    await client.query(
      `INSERT INTO probashi_shield.registry_licence_changes
         (snapshot_id, licence_no, change, from_status, to_status, from_valid_until, to_valid_until)
       SELECT $1, n, c, fs, ts, fv::date, tv::date
       FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[]) AS t(n, c, fs, ts, fv, tv)`,
      [snapshotId, changes.map(c => c.licenceNo), changes.map(c => c.change), changes.map(c => c.fromStatus ?? null),
        changes.map(c => c.toStatus ?? null), changes.map(c => c.fromValidUntil ?? null), changes.map(c => c.toValidUntil ?? null)],
    );
  }
  await client.query('UPDATE probashi_shield.registry_snapshots SET changes_count = $2 WHERE id = $1', [snapshotId, changes.length]);

  const agencyResponses = await reconcileAgencies(client, { snapshotId, sourceUrl: snapshot.sourceUrl || SOURCE_URL, now });
  return {
    snapshotId: String(snapshotId), agencies: agencies.length, parseErrors: errors.length,
    changes: changes.length, agencyResponses,
  };
}

module.exports = { applySnapshot, recordFailure, fetchAllowed, diffLicences, MIN_HOURS_BETWEEN_FETCHES };
