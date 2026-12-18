// Trains the learned second opinion (server/services/scamModel.js) and chooses how it may count.
//   node benchmark/train-model.js <bengali-sms rows.jsonl>     (bnsms.js prints where it saved a copy)
// Trains on the SMS set's train split and our dev and test messages. Compares ways to combine it with the
// rules on the SMS validation split and our round2 messages. Never reads the SMS test split or our final messages.
const fs = require('node:fs');
const path = require('node:path');
const { checkMessage, maskMessage } = require('../server/services/scamDetector');
const { features, size, probability } = require('../server/services/scamModel');
const { score } = require('./run');

const aboutWork = /চাকরি|চাকুরি|বিদেশ|ভিসা|প্রবাস|মালয়েশিয়া|সৌদি|দুবাই|কাতার|ওমান|ইতালি|রোমানিয়া|\bjobs?\b|\bvisa\b|chakri|bidesh|abroad|overseas|malaysia|saudi|dubai|qatar|recruit|salary|বেতন/i;
const sms = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map(line => JSON.parse(line))
  .map(row => ({ set: `sms-${row.split}`, scam: row.label === 'smish', text: row.text }));
const ours = fs.readFileSync(path.join(__dirname, 'messages.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
  .map(row => ({ set: `ours-${row.split}`, scam: row.label === 'scam', text: row.text }));
const all = [...sms, ...ours].filter(row => !['sms-test', 'ours-final'].includes(row.set));
const train = all.filter(row => ['sms-train', 'ours-dev', 'ours-test'].includes(row.set));
const check = all.filter(row => ['sms-validation', 'ours-round2'].includes(row.set));
for (const row of all) row.x = features(maskMessage(row.text));

// Logistic regression, AdaGrad, L2, classes weighted to count equally; a fixed shuffle so a rerun gives the same model.
function fit(rows, { epochs = 12, rate = 0.5, l2 = 1e-6 } = {}) {
  const weights = new Float64Array(size), squares = new Float64Array(size).fill(1e-8);
  let bias = 0, biasSquare = 1e-8;
  const positives = rows.filter(row => row.scam).length;
  const weightOf = row => rows.length / 2 / (row.scam ? positives : rows.length - positives);
  let seed = 42;
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
  const order = rows.map((_, index) => index);
  for (let epoch = 0; epoch < epochs; epoch += 1) {
    for (let index = order.length - 1; index > 0; index -= 1) {
      const other = Math.floor(random() * (index + 1));
      [order[index], order[other]] = [order[other], order[index]];
    }
    for (const position of order) {
      const row = rows[position];
      let sum = bias;
      for (const [bucket, value] of row.x) sum += weights[bucket] * value;
      const error = (1 / (1 + Math.exp(-sum)) - (row.scam ? 1 : 0)) * weightOf(row);
      for (const [bucket, value] of row.x) {
        const gradient = error * value + l2 * weights[bucket];
        squares[bucket] += gradient * gradient;
        weights[bucket] -= rate * gradient / Math.sqrt(squares[bucket]);
      }
      biasSquare += error * error;
      bias -= rate * error / Math.sqrt(biasSquare);
    }
  }
  const sparse = {};
  weights.forEach((weight, bucket) => { if (Math.abs(weight) >= 0.0005) sparse[bucket] = Number(weight.toFixed(4)); });
  return { bias: Number(bias.toFixed(4)), weights: sparse };
}

async function main() {
  const model = fit(train);
  for (const row of check) {
    row.p = probability(model, maskMessage(row.text));
    row.level = (await checkMessage(row.text)).level;
  }
  const ways = {
    'rules alone': () => row => row.level === 'high',
    'model alone': t => row => row.p >= t,
    'rules, or model alone': t => row => row.level === 'high' || row.p >= t,
    'rules, or model with a rule warning': t => row => row.level === 'high' || (row.level === 'medium' && row.p >= t),
  };
  const groups = { 'sms validation, all': check.filter(row => row.set === 'sms-validation'), 'sms validation, work': check.filter(row => row.set === 'sms-validation' && aboutWork.test(row.text)), 'our round2': check.filter(row => row.set === 'ours-round2') };
  for (const [name, way] of Object.entries(ways)) {
    for (const t of name === 'rules alone' ? [null] : [0.5, 0.7, 0.8, 0.9, 0.95]) {
      const flag = way(t);
      console.log(`${name}${t === null ? '' : ` t=${t}`}`.padEnd(44), Object.entries(groups).map(([group, rows]) => {
        const s = score(rows.map(row => ({ label: row.scam ? 'scam' : 'legit', flagged: flag(row) })));
        return `${group}: caught ${s.tp}/${s.tp + s.fn} false ${s.fp}/${s.fp + s.tn}`;
      }).join(' | '));
    }
  }
  const out = { trainedOn: `${train.length} messages: SMS train split and our dev and test messages`, trainedAt: '2026-12-18', ...model };
  fs.writeFileSync(path.join(__dirname, '../server/services/scamModel.json'), `${JSON.stringify(out)}\n`);
  console.log('weights kept', Object.keys(model.weights).length);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
