const assert = require('node:assert/strict');
const { test } = require('node:test');
const { extractDocumentData, feeBand, runCrossDocumentAudit } = require('../services/forensicsEngine');
const { answer } = require('../services/ragAssistant');

test('the green fee band ends at the recorded cap, to the paisa', () => {
  assert.equal(feeBand(78990, 78990), 'Green');
  assert.equal(feeBand(78990.01, 78990), 'Amber');
  assert.equal(feeBand(118485, 78990), 'Amber');
  assert.equal(feeBand(118485.01, 78990), 'Red');
});

test('contradictory destinations withhold the fee verdict and salary differences stay visible', () => {
  const documents = [
    { id: 1, doc_type: 'job_offer', extraction_status: 'confirmed', extracted_data: { destination_country: 'Malaysia', monthly_salary_bdt: '40,000' } },
    { id: 2, doc_type: 'contract', extraction_status: 'confirmed', extracted_data: { destination_country: 'Singapore', monthly_salary_bdt: '৪৫,০০০' } },
    { id: 3, doc_type: 'receipt', extraction_status: 'confirmed', extracted_data: { total_fee_bdt: 450000 } },
  ];
  const report = runCrossDocumentAudit({ documents, corridors: [{ id: 1, country: 'Malaysia', max_legal_fee_bdt: 78990 }] });
  assert.equal(report.feeVerdict, null);
  assert.equal(report.corridor, null);
  assert.deepEqual(report.mismatches.map(entry => entry.code), ['DESTINATION_MISMATCH', 'SALARY_MISMATCH']);
  documents[1].extraction_status = 'needs_confirmation';
  const reviewed = runCrossDocumentAudit({ documents, corridors: [{ id: 1, country: 'Malaysia', max_legal_fee_bdt: 78990 }] });
  assert.equal(reviewed.needsConfirmation, true);
  assert.equal(reviewed.feeVerdict, 'Red');
  assert.deepEqual(reviewed.mismatches, []);
});

test('invalid uploads are rejected and missing Gemini credentials permit manual recovery', async () => {
  process.env.GEMINI_API_KEY = '';
  await assert.rejects(extractDocumentData({ fileBuffer: Buffer.from('<html>test</html>'), mimeType: 'application/pdf' }),
    { code: 'INVALID_DOCUMENT_FILE' });
  await assert.rejects(extractDocumentData({ fileBuffer: Buffer.from('%PDF-1.4 synthetic'), mimeType: 'application/pdf' }),
    { code: 'MANUAL_INPUT_REQUIRED' });
  const manual = await extractDocumentData({ manualData: { destination_country: 'Malaysia', total_fee_bdt: '৪০,০০০' } });
  assert.equal(manual.data.total_fee_bdt, 40000);
  assert.equal(manual.extractionMethod, 'manual_fallback');
});

test('assistant uses known fee data, names its source and recovers when retrieval fails', async () => {
  const db = { query: async sql => ({ rows: sql.includes('FROM probashi_shield.corridors') ? [{
    id: 1, country: 'Malaysia', max_legal_fee_bdt: '78990', min_expected_salary_bdt: null, rule_source: 'Historical fixture',
  }] : [] }) };
  const grounded = await answer({ db, userId: 1, language: 'en', message: 'What is the Malaysia recruitment fee cap?' });
  assert.equal(grounded.mode, 'deterministic_rag');
  assert.match(grounded.reply, /78,990 BDT.*Historical fixture/);
  const degraded = await answer({ db: { query: async () => { throw new Error('Fixture outage'); } },
    userId: 1, language: 'bn', message: 'হেল্পলাইন নম্বর কত?' });
  assert.equal(degraded.degraded, true);
  assert.match(degraded.reply, /১৬১৩৫/);
  assert.ok(degraded.citations.some(citation => citation.id === 'helpline' && citation.url.includes('probashi.gov.bd')));
});

test('assistant answers RL numbers from the official registry, with its source and date, in every language', async () => {
  const fetched = '2026-12-14T15:29:13.757Z';
  const registry = {
    RL0001: { licence_no: 'RL0001', name: 'Synthetic Active Overseas', status: 'Active', valid_until: '2030-01-01' },
    RL2058: { licence_no: 'RL2058', name: 'Synthetic Expired Travels', status: 'Active', valid_until: '2020-01-01' },
  };
  const db = { query: async (sql, params) => {
    if (sql.includes('registry_snapshots')) return { rows: [{ fetched_at: fetched }] };
    if (sql.includes('registry_licences')) return { rows: params[0].map(no => registry[no]).filter(Boolean) };
    return { rows: [] };
  } };
  const en = await answer({ db, userId: 1, language: 'en', message: 'Is agency rl-1 safe? And RL 2058, RL7777?' });
  assert.match(en.reply, /BMET RAIMS public registry \(copied 2026-12-14\): licence RL0001 \(Synthetic Active Overseas\) is Active, valid until 2030-01-01\./);
  assert.match(en.reply, /RL2058 .*validity date has passed: do not pay/);
  assert.match(en.reply, /Licence RL7777 is not in the BMET RAIMS public registry/);
  assert.doesNotMatch(en.reply, /was not found in the registry/, 'no duplicate generic answer');
  const cited = en.citations.filter(c => c.type === 'registry');
  assert.deepEqual(cited.map(c => c.id), ['RL0001', 'RL2058', 'RL7777']);
  assert.ok(cited.every(c => c.date === fetched && c.url === 'https://raims.oep.gov.bd/agencies' && c.source === 'BMET RAIMS public registry'));

  const bn = await answer({ db, userId: 1, language: 'auto', message: 'RL০০০১ এজেন্সি কি নিরাপদ?' });
  assert.equal(bn.language, 'bn');
  assert.match(bn.reply, /BMET RAIMS সরকারি রেজিস্ট্রি \(2026-12-14-এ কপি\): লাইসেন্স RL0001/);
  const banglish = await answer({ db, userId: 1, language: 'auto', message: 'RL7777 agency ki safe?' });
  assert.equal(banglish.language, 'banglish');
  assert.match(banglish.reply, /RL7777 BMET RAIMS sarkari registry te nei/);

  // Before the first sync the assistant still answers, from the directory alone.
  const unsynced = { query: async sql => ({ rows: sql.includes('registry_snapshots') ? [] : [] }) };
  const fallback = await answer({ db: unsynced, userId: 1, language: 'en', message: 'Is RL7777 safe?' });
  assert.match(fallback.reply, /RL7777 was not found in the registry/);
});
