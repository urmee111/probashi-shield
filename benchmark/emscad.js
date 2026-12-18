// Outside comparison: the scam rules on EMSCAD, real English job adverts labelled by their publisher as genuine or fraudulent.
//   node benchmark/emscad.js <fake_job_postings.csv>
// Writes emscad.json. The adverts themselves are not copied here; README.md says where to get the file.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { checkMessage, maxLength } = require('../server/services/scamDetector');
const { score, levelCounts } = require('./run');

function parseCsv(text) {
  const rows = [[]];
  for (const [, quoted, bare, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^,\r\n]*))(,|\r?\n|$)/g)) {
    rows.at(-1).push(quoted === undefined ? bare : quoted.replace(/""/g, '"'));
    if (end === '') break;
    if (end !== ',') rows.push([]);
  }
  return rows.filter(row => row.length > 1);
}
assert.deepEqual(parseCsv('a,b\n"x, ""y""\nz",\n'), [['a', 'b'], ['x, "y"\nz', '']]);

async function main() {
  const csv = fs.readFileSync(process.argv[2]);
  const [header, ...rows] = parseCsv(csv.toString('utf8'));
  assert.ok(rows.every(row => row.length === header.length), 'every row has every column');
  const reference = JSON.parse(fs.readFileSync(path.join(__dirname, 'reference.json'), 'utf8'));
  const scored = [];
  for (const row of rows) {
    const advert = Object.fromEntries(header.map((name, index) => [name, row[index]]));
    assert.match(advert.fraudulent, /^[01]$/);
    const text = ['title', 'salary_range', 'description', 'requirements', 'benefits', 'company_profile'].map(name => advert[name]).filter(Boolean).join('\n');
    // The app accepts at most this many characters, so a longer advert is cut where a user would have to cut it.
    const { level } = await checkMessage(Array.from(text).slice(0, maxLength).join(''), reference);
    scored.push({ label: advert.fraudulent === '1' ? 'scam' : 'legit', level, flagged: level === 'high' });
  }
  const result = { sha256: crypto.createHash('sha256').update(csv).digest('hex'), rules: { ...score(scored), levels: levelCounts(scored) } };
  fs.writeFileSync(path.join(__dirname, 'emscad.json'), `${JSON.stringify(result, null, 1)}\n`);
  console.log(JSON.stringify(result, null, 1));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
