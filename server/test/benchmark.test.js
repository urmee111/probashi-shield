const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { compute } = require('../../benchmark/run');

// The numbers on the website, in the README and on Kaggle come from results.json. If the rules or the benchmark
// change, this fails until `node benchmark/run.js` is run again, so a published number can never be out of date.
test('the published benchmark numbers are what the current code produces', async () => {
  const { results } = await compute();
  for (const file of ['benchmark/results.json', 'client/src/data/benchmark.json']) {
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(__dirname, '../..', file), 'utf8')), JSON.parse(JSON.stringify(results)), file);
  }
});
