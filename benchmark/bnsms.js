// Outside test in Bangla: the scam rules on the public Bengali SMS smishing set (shariul-islam/bengali-sms-smishing-dataset,
// MIT licence; 7,005 SMS in Bangla, Banglish, English and code-mixed text, labelled smish, promo or normal).
//   node benchmark/bnsms.js [rows.jsonl]   reads a saved copy, or fetches the rows from Hugging Face and prints where it saved them
// Writes bnsms.json. The SMS are not copied into this repository: many carry real phone numbers.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { checkMessage, levelOf, maxLength } = require('../server/services/scamDetector');
const { score, levelCounts } = require('./run');

const dataset = 'shariul-islam/bengali-sms-smishing-dataset';
// Messages about jobs, visas or going abroad: the part of the set that is about what ShottiKina checks.
const aboutWork = /চাকরি|চাকুরি|বিদেশ|ভিসা|প্রবাস|মালয়েশিয়া|সৌদি|দুবাই|কাতার|ওমান|ইতালি|রোমানিয়া|\bjobs?\b|\bvisa\b|chakri|bidesh|abroad|overseas|malaysia|saudi|dubai|qatar|recruit|salary|বেতন/i;

async function fetchRows() {
  const rows = [];
  for (const split of ['train', 'validation', 'test']) {
    for (let offset = 0; ; offset += 100) {
      const url = `https://datasets-server.huggingface.co/rows?dataset=${dataset}&config=default&split=${split}&offset=${offset}&length=100`;
      let body;
      for (let attempt = 0; attempt < 10 && !body; attempt++) {
        const response = await fetch(url);
        if (response.ok) body = await response.json();
        else await new Promise(resolve => setTimeout(resolve, 8000));
      }
      if (!body) throw new Error(`Hugging Face did not answer for ${split} at ${offset}. Run again.`);
      rows.push(...body.rows.map(({ row }) => ({ split, ...row })));
      if (offset + 100 >= body.num_rows_total) break;
    }
  }
  const saved = path.join(os.tmpdir(), 'bengali-sms-smishing.jsonl');
  fs.writeFileSync(saved, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  console.error(`saved a copy to ${saved}`);
  return rows;
}

async function main() {
  const rows = process.argv[2]
    ? fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map(line => JSON.parse(line))
    : await fetchRows();
  if (rows.length !== 7005 || rows.some(row => !['smish', 'promo', 'normal'].includes(row.label))) throw new Error('unexpected copy of the dataset');
  const reference = JSON.parse(fs.readFileSync(path.join(__dirname, 'reference.json'), 'utf8'));
  const scored = [];
  for (const row of rows) {
    const { level, indicators } = await checkMessage(Array.from(row.text).slice(0, maxLength).join(''), reference);
    // The same check with the trained model's sign taken out, to show what the model alone adds.
    const noModel = levelOf(indicators.filter(item => item.code !== 'learnedModel')).level;
    scored.push({ split: row.split, work: aboutWork.test(row.text), variety: row.source, label: row.label === 'smish' ? 'scam' : 'legit', level, flagged: level === 'high', noModel });
  }
  const measure = list => ({ ...score(list), levels: levelCounts(list) });
  // Identifies the copy measured; the order is fixed by split, then row.
  const sha256 = crypto.createHash('sha256').update(rows.map(row => `${row.split}\t${row.label}\t${row.text}`).join('\n')).digest('hex');
  // The rules were changed on 2026-12-18 by looking at train and validation only, so only test is a fair measure.
  const unseen = scored.filter(row => row.split === 'test'), seen = scored.filter(row => row.split !== 'test');
  const result = {
    dataset, sha256,
    // The rules before the 2026-12-18 change (commit 8af9aa1) on the same test split; check out that commit to repeat it.
    beforeChange: { commit: '8af9aa1', aboutWork: { caught: 3, scams: 24, falseAlarms: 0, honest: 13 }, all: { caught: 29, scams: 561, falseAlarms: 28, honest: 840 } },
    test: {
      aboutWork: measure(unseen.filter(row => row.work)), all: measure(unseen),
      byVariety: Object.fromEntries([...new Set(unseen.map(row => row.variety))].sort().map(variety => [variety, measure(unseen.filter(row => row.work && row.variety === variety))])),
    },
    seen: { aboutWork: measure(seen.filter(row => row.work)), all: measure(seen) },
  };
  const bare = list => list.map(row => ({ ...row, level: row.noModel, flagged: row.noModel === 'high' }));
  result.testWithoutModel = { aboutWork: measure(bare(unseen.filter(row => row.work))), all: measure(bare(unseen)) };
  fs.writeFileSync(path.join(__dirname, 'bnsms.json'), `${JSON.stringify(result, null, 1)}\n`);
  const line = (name, item) => console.log(name.padEnd(18), `n=${item.total} caught=${item.tp}/${item.tp + item.fn} false=${item.fp}/${item.fp + item.tn} precision=${item.precision} recall=${item.recall}`, JSON.stringify(item.levels));
  line('test, about work', result.test.aboutWork);
  line('test, all', result.test.all);
  for (const [variety, item] of Object.entries(result.test.byVariety)) line(`test work ${variety}`, item);
  line('seen, about work', result.seen.aboutWork);
  line('seen, all', result.seen.all);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
