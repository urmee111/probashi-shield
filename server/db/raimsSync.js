// Syncs the BMET RAIMS public registry once and exits, for a daily external scheduler (for example a Render
// cron job). Fetches at most once every 20 hours, failed attempts included; --force skips that wait.
// --file <page.html> replays a stored page instead of fetching (to test a simulated status change).
// A failed fetch or parse is recorded and keeps the last good data. Exits 1 on failure.
const fs = require('node:fs');
const crypto = require('node:crypto');
const { pool } = require('./pool');
const { inTransaction } = require('./transaction');
const { fetchRegistry } = require('../services/raimsRegistry');
const { applySnapshot, recordFailure, fetchAllowed } = require('../services/registrySync');

// Returns false when skipped, true when synced; throws after recording a failure.
async function syncOnce({ force = false, file = null } = {}) {
  // shortcut: check-then-fetch is not atomic; two API instances could both fetch once. Fine on one Render instance.
  if (!file && !force && !(await fetchAllowed(pool))) return false;
  let snapshot;
  try {
    snapshot = file
      ? { html: fs.readFileSync(file, 'utf8'), sourceUrl: `file:${file}`, fetchedAt: new Date() }
      : await fetchRegistry();
    const result = await inTransaction(client => applySnapshot(client, snapshot));
    console.log(`RAIMS sync: snapshot ${result.snapshotId}, ${result.agencies} agencies, ${result.parseErrors} parse problems, `
      + `${result.changes} changes, ${result.agencyResponses.length} directory agencies updated.`);
    for (const r of result.agencyResponses) console.log(`  agency ${r.agencyId}: ${r.from} -> ${r.to}, ${r.journeysAffected} journeys`);
    return true;
  } catch (error) {
    const contentSha256 = snapshot?.html ? crypto.createHash('sha256').update(snapshot.html).digest('hex') : null;
    await recordFailure(pool, { error, contentSha256, sourceUrl: snapshot?.sourceUrl }).catch(() => {});
    throw Object.assign(new Error(`RAIMS sync failed; the last good snapshot stays in use: ${error.message}`), { cause: error });
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const fileIndex = args.indexOf('--file');
  syncOnce({ force: args.includes('--force'), file: fileIndex >= 0 ? args[fileIndex + 1] : null })
    .then(synced => { if (!synced) console.log('RAIMS sync skipped: the registry was fetched less than 20 hours ago.'); })
    .catch((error) => { console.error(error.message); process.exitCode = 1; })
    .finally(() => pool.end());
}

module.exports = { syncOnce };
