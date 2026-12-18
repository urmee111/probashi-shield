// The single place the journey asks "may this agency recruit?". An agency whose licence number is in the
// official BMET RAIMS registry (synced by db/raimsSync.js) gets an official answer with its source and the
// snapshot time; any other agency (the demo directory fixtures) gets official: false. Callers depend only on
// this result shape, never on the tables directly.
const { compareNames } = require('./nameMatch');
const { SOURCE_NAME, SOURCE_URL, canonicalLicenceNo, isVerifiedStatus } = require('./raimsRegistry');

const demoSource = 'demo_directory';
const EXPIRY_WARNING_DAYS = 30;
const STALE_AFTER_HOURS = 48;
const DAY_MS = 86400000;

// Official reading of one registry row on a given day. Active with a validity date in the past is expired:
// warn for the last 30 days, block after.
function assessLicence(row, now = new Date()) {
  // valid_until is 'YYYY-MM-DD' text; the licence is good through the end of that day (UTC).
  const validUntil = row.valid_until ? new Date(`${row.valid_until}T23:59:59.999Z`) : null;
  const expiresInDays = validUntil ? Math.floor((validUntil - now) / DAY_MS) : null;
  const expired = validUntil !== null && validUntil < now;
  const verified = isVerifiedStatus(row.status) && !expired;
  return {
    registryStatus: row.status,
    validUntil: validUntil ? validUntil.toISOString().slice(0, 10) : null,
    expiresInDays,
    expired,
    expiryWarning: verified && expiresInDays !== null && expiresInDays <= EXPIRY_WARNING_DAYS,
    verified,
    // The directory status the registry asks for: cancelled licences are revoked, anything else not verified is suspended.
    directoryStatus: verified ? 'verified' : row.status.trim().toLowerCase() === 'cancelled' ? 'revoked' : 'suspended',
  };
}

// The registry row for an agency, or null. The names must not be plainly different: a real licence number
// quoted under someone else's name is not that agency's licence.
async function findOfficialLicence(db, agency) {
  const licenceNo = canonicalLicenceNo(agency.license_no);
  if (!licenceNo) return null;
  const { rows: [row] } = await db.query(
    `SELECT l.licence_no, l.name, l.status, l.valid_until::text AS valid_until, s.fetched_at
     FROM probashi_shield.registry_licences l
     CROSS JOIN LATERAL (SELECT fetched_at FROM probashi_shield.registry_snapshots
                         WHERE source = 'raims' AND outcome = 'ok' ORDER BY id DESC LIMIT 1) s
     WHERE l.licence_no = $1`, [licenceNo],
  );
  if (!row || compareNames(agency.name, row.name) === 'different') return null;
  return row;
}

function officialResult(row, now = new Date()) {
  const assessment = assessLicence(row, now);
  const checkedAt = new Date(row.fetched_at);
  return {
    ...assessment,
    licenceNo: row.licence_no,
    registryName: row.name,
    source: SOURCE_NAME,
    sourceUrl: SOURCE_URL,
    official: true,
    checkedAt: checkedAt.toISOString(),
    stale: now - checkedAt > STALE_AFTER_HOURS * 3600000,
  };
}

// An RL number looked up in the latest good RAIMS snapshot: { synced: false } before the first sync, otherwise
// { checkedAt, licence } where licence is null when the number is not listed. Used by the website and the bot.
async function lookupLicence(db, licenceNo, now = new Date()) {
  const { rows: [snapshot] } = await db.query(
    `SELECT fetched_at FROM probashi_shield.registry_snapshots
     WHERE source = 'raims' AND outcome = 'ok' ORDER BY id DESC LIMIT 1`,
  );
  if (!snapshot) return { synced: false };
  const { rows: [row] } = await db.query(
    'SELECT licence_no, name, status, valid_until::text AS valid_until FROM probashi_shield.registry_licences WHERE licence_no = $1',
    [licenceNo],
  );
  const checkedAt = new Date(snapshot.fetched_at).toISOString();
  if (!row) return { synced: true, checkedAt, licence: null };
  const { directoryStatus, ...licence } = officialResult({ ...row, fetched_at: snapshot.fetched_at }, now);
  return { synced: true, checkedAt, licence };
}

async function checkAgency(db, agencyId, now = new Date()) {
  const { rows: [agency] } = await db.query(
    'SELECT id, name, license_no, status FROM probashi_shield.agencies WHERE id = $1', [agencyId],
  );
  if (!agency) return null;
  const row = await findOfficialLicence(db, agency);
  if (row) {
    const official = officialResult(row, now);
    return {
      ...official,
      agencyId: agency.id,
      licenseNo: agency.license_no,
      // Both must agree: the directory status (an administrator may have flagged it) and the registry today.
      status: official.verified ? agency.status : agency.status === 'verified' ? official.directoryStatus : agency.status,
      verified: agency.status === 'verified' && official.verified,
    };
  }
  return {
    agencyId: agency.id,
    licenseNo: agency.license_no,
    status: agency.status,
    // Only an explicit "verified" passes. Flagged, revoked, suspended and any future status do not.
    verified: agency.status === 'verified',
    source: demoSource,
    official: false,
    checkedAt: now.toISOString(),
  };
}

module.exports = { checkAgency, lookupLicence, assessLicence, findOfficialLicence, officialResult, EXPIRY_WARNING_DAYS };
