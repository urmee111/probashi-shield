// Phase 2 proof of concept: fetch the RAIMS registry once, parse it, print counts. Writes nothing.
// Run by hand from server/: `node db/raimsProbe.js` (or `node db/raimsProbe.js saved-page.html` to skip the fetch).
const fs = require('node:fs');
const crypto = require('node:crypto');
const { fetchRegistry, parseRegistryHtml, countByStatus, isVerifiedStatus, SOURCE_NAME } = require('../services/raimsRegistry');

async function main() {
  const file = process.argv[2];
  const snapshot = file
    ? { html: fs.readFileSync(file, 'utf8'), sourceUrl: file, fetchedAt: fs.statSync(file).mtime.toISOString() }
    : await fetchRegistry();
  snapshot.contentSha256 ||= crypto.createHash('sha256').update(snapshot.html).digest('hex');

  const { agencies, errors } = parseRegistryHtml(snapshot.html);
  const counts = countByStatus(agencies);
  const verified = agencies.filter((a) => isVerifiedStatus(a.status)).length;
  const today = new Date().toISOString().slice(0, 10);
  const activeButPastValidity = agencies.filter((a) => isVerifiedStatus(a.status) && a.validUntil && a.validUntil < today).length;
  const duplicates = agencies.length - new Set(agencies.map((a) => a.licenceNo)).size;

  console.log(`Source: ${SOURCE_NAME} (${snapshot.sourceUrl})`);
  console.log(`Fetched: ${snapshot.fetchedAt}  sha256: ${snapshot.contentSha256}`);
  console.log(`Agencies parsed: ${agencies.length}  parse problems: ${errors.length}  duplicate licence numbers: ${duplicates}`);
  console.table(Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([status, n]) => ({ status, agencies: n })));
  console.log(`Counted as verified (Active only): ${verified}; not verified: ${agencies.length - verified}`);
  console.log(`Active but validity date already passed: ${activeButPastValidity}`);
  if (errors.length) console.log('First parse problems:', errors.slice(0, 5));
  console.log('Sample rows:', agencies.slice(0, 3));
}

main().catch((error) => {
  console.error(`RAIMS probe failed: ${error.message}`);
  process.exitCode = 1;
});
