process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:9/probashi_test'; // loaded with the pool, never used
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { maskText, maskDeep } = require('../services/sensitiveData');
const { logAudit } = require('../services/auditLogger');

test('phone numbers, emails, passports and NID numbers are masked, in English and Bangla digits', () => {
  assert.equal(maskText('Call 01712345678 or +880 1812-345678'), 'Call [phone] or [phone]');
  assert.equal(maskText('ফোন ০১৭১২৩৪৫৬৭৮'), 'ফোন [phone]');
  assert.equal(maskText('mail agent.x@example.com now'), 'mail [email] now');
  assert.equal(maskText('Passport BN0123456 and A01234567'), 'Passport [passport] and [passport]');
  assert.equal(maskText('NID 1234567890, 1990123456789 or 19901234567890123'), 'NID [id number], [id number] or [id number]');
});

test('ordinary facts stay readable', () => {
  const text = 'Licence RL-9911 (RL0001), fee 450,000 BDT, 4.5 lakh, due 2026-12-14T15:29:13Z, journey 42';
  assert.equal(maskText(text), text);
});

test('every string inside audit details is masked; numbers, keys and structure are kept', () => {
  const details = { reason: 'Agent phone 01712345678', count: 3, nested: [{ note: 'x@y.org' }], at: null, ok: true };
  assert.deepEqual(maskDeep(details), { reason: 'Agent phone [phone]', count: 3, nested: [{ note: '[email]' }], at: null, ok: true });
});

test('an audit log entry is masked before it reaches the append-only table', async () => {
  let saved;
  await logAudit({ actorId: 1, action: 'TEST', entityType: 'user', entityId: 1, details: { reason: 'Called ০১৭১২৩৪৫৬৭৮, passport AB1234567, NID 1990123456789' } },
    { query: async (_sql, params) => { saved = params.at(-1); return { rows: [{ id: 7 }] }; } });
  assert.deepEqual(JSON.parse(saved), { reason: 'Called [phone], passport [passport], NID [id number]' });
});
