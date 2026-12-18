// A small learned second opinion for the scam check: logistic regression over hashed words, word pairs and
// letter triples of the masked message. It runs here, with no network and no AI service, and is trained by
// benchmark/train-model.js. The rules stay in charge; checkMessage decides how much this score may count.
const fs = require('node:fs');
const path = require('node:path');

const size = 2 ** 16;

// FNV-1a: a stable 32-bit hash, so a feature lands in the same bucket in training and here.
function hash(text) {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value % size;
}

// masked: the text after maskMessage. Returns bucket -> weight, scaled to length 1 so long messages do not dominate.
function features(masked) {
  const words = masked.toLowerCase().normalize('NFC').match(/\[[a-z ]+\]|[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const counts = new Map();
  const add = key => counts.set(hash(key), (counts.get(hash(key)) ?? 0) + 1);
  words.forEach((word, index) => {
    add(`w:${word}`);
    if (index > 0) add(`b:${words[index - 1]} ${word}`);
    const letters = Array.from(`<${word}>`);
    for (let start = 0; start + 3 <= letters.length; start += 1) add(`c:${letters.slice(start, start + 3).join('')}`);
  });
  const norm = Math.sqrt([...counts.values()].reduce((sum, count) => sum + Math.log1p(count) ** 2, 0)) || 1;
  return new Map([...counts].map(([bucket, count]) => [bucket, Math.log1p(count) / norm]));
}

function probability(model, masked) {
  let sum = model.bias;
  for (const [bucket, value] of features(masked)) sum += (model.weights[bucket] ?? 0) * value;
  return 1 / (1 + Math.exp(-sum));
}

let loaded;
function loadModel() {
  if (loaded === undefined) {
    const file = path.join(__dirname, 'scamModel.json');
    loaded = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  }
  return loaded;
}

// The model's probability that a masked message is a scam, or null when no trained model is installed.
function modelScore(masked) {
  const model = loadModel();
  return model ? probability(model, masked) : null;
}

module.exports = { features, hash, loadModel, modelScore, probability, size };
