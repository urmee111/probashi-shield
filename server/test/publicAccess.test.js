const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');

// What works without signing in, and what does not. No database: the pool is replaced before the app loads.
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:9/probashi_test';
process.env.JWT_SECRET = 'public-access-test-secret-that-is-long-enough';
process.env.TRUST_PROXY_HOPS = '1';
const { pool } = require('../db/pool');
process.env.GEMINI_API_KEY = '';

const queries = [];
let countingFails = false;
pool.query = async (sql, params = []) => {
  queries.push({ sql, params });
  if (countingFails && sql.includes('public_check_counts')) throw Object.assign(new Error('missing'), { code: '42P01' });
  if (sql.includes('registry_snapshots')) return { rows: [{ fetched_at: new Date() }] };
  if (sql.includes('registry_licences')) {
    return { rows: params[0] === 'RL0001' ? [{ licence_no: 'RL0001', name: 'Synthetic Overseas', status: 'Active', valid_until: '2099-01-01' }] : [] };
  }
  return { rows: [], rowCount: 0 };
};

const app = require('../index');
let server;
let base;
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => new Promise(resolve => server.close(resolve)));

const message = 'Malaysia job, 100% visa guarantee. Advance 50k bkash 01712345678.';
const scamCheck = (ip, body = { text: message }, headers = {}) => fetch(`${base}/scam/check`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...headers }, body: JSON.stringify(body),
});

test('a scam check without signing in answers, and keeps nothing but a total', async () => {
  queries.length = 0;
  const response = await scamCheck('203.0.113.1');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).level, 'high');
  const writes = queries.filter(({ sql }) => /INSERT|UPDATE/.test(sql));
  assert.equal(writes.length, 1);
  assert.match(writes[0].sql, /public_check_counts/);
  assert.deepEqual(writes[0].params, ['scam', 'high']);
});

test('the anonymous limit is 10 a minute per address', async () => {
  for (let i = 0; i < 10; i += 1) assert.equal((await scamCheck('203.0.113.2')).status, 200);
  const blocked = await scamCheck('203.0.113.2');
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  // An address the client invents in front of the real one does not help; another visitor is not affected.
  assert.equal((await scamCheck('198.51.100.9, 203.0.113.2')).status, 429);
  assert.equal((await scamCheck('203.0.113.3')).status, 200);
});

test('Gemini needs an account, and a bad token is refused instead of treated as anonymous', async () => {
  const ai = await scamCheck('203.0.113.4', { text: message, useAi: true });
  assert.equal(ai.status, 401);
  assert.equal((await ai.json()).code, 'aiNeedsSignIn');
  assert.equal((await scamCheck('203.0.113.4', { text: message }, { authorization: 'Bearer not-a-token' })).status, 401);
});

test('the licence check is open, and still answers when the count cannot be saved', async () => {
  countingFails = true;
  const listed = await fetch(`${base}/directory/licences/RL0001`);
  assert.equal(listed.status, 200);
  assert.equal((await listed.json()).licence.verified, true);
  assert.equal((await fetch(`${base}/directory/licences/RL7777`)).status, 404);
  countingFails = false;
});

test('everything personal still needs an account', async () => {
  for (const path of ['/journeys', '/documents', '/complaints', '/risk', '/admin/agencies', '/auth/me', '/agency-accounts/mine']) {
    assert.equal((await fetch(base + path)).status, 401, path);
  }
  for (const path of ['/documents/upload', '/assistant/chat', '/pathways/recommend', '/complaints']) {
    const response = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(response.status, 401, path);
  }
});
