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
