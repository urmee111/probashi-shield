const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { after, before, test } = require('node:test');

// Every endpoint against every role. A route that is missing from the table below fails the suite, so a new one
// cannot be added without deciding who may call it. The pool is an in-memory fake: what is tested is the real
// token check and the real role and ownership guards, not the queries behind them (the integration test does that).
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:9/probashi_test';
process.env.JWT_SECRET = 'authorization-matrix-secret-that-is-long-enough';
process.env.GEMINI_API_KEY = '';

const jwt = require('jsonwebtoken');
const { pool } = require('../db/pool');

const OWNER = 1;
const users = {
  owner: { id: OWNER, email: 'owner@example.test', role: 'worker' },
  otherWorker: { id: 2, email: 'other@example.test', role: 'worker' },
  nominee: { id: 3, email: 'nominee@example.test', role: 'nominee' },
  caseworker: { id: 4, email: 'caseworker@example.test', role: 'caseworker' },
  agency: { id: 5, email: 'agency@example.test', role: 'agency' },
  admin: { id: 6, email: 'admin@example.test', role: 'admin' },
};
async function fakeQuery(sql, params = []) {
  const text = typeof sql === 'string' ? sql : sql.text;
  const rows = list => ({ rows: list, rowCount: list.length });
  if (/SELECT 1 FROM probashi_shield\.users u WHERE u\.id = \$1 AND lower/.test(text)) {
    return rows(Object.values(users).filter(user => user.id === params[0] && user.email === params[1] && user.role === params[2]));
  }
  if (/SELECT 1 FROM probashi_shield\.agency_accounts/.test(text)) return rows(params[0] === users.agency.id ? [{}] : []);
  if (/FROM probashi_shield\.users WHERE id = \$1/.test(text)) return rows(Object.values(users).filter(user => user.id === params[0]));
  if (/SELECT worker_id FROM probashi_shield\.(?:journeys|documents) WHERE id = \$1/.test(text)) return rows([{ worker_id: OWNER }]);
  if (/SELECT u\.id FROM probashi_shield\.users u WHERE u\.id = \$1 AND u\.role = 'worker'/.test(text)) return rows([{ id: OWNER }]);
  return rows([]);
}
pool.query = fakeQuery;
pool.connect = async () => ({ query: fakeQuery, release() {} });

const PUBLIC = 'public';
const signedIn = Object.keys(users);
const workers = ['owner', 'otherWorker'];
const ownRecord = ['owner', 'admin']; // the worker it belongs to, or an administrator
const cases = [...workers, 'caseworker', 'admin'];

// [mount, { 'METHOD /path': who may pass }]. Anyone else signed in gets 403, anyone not signed in 401.
const matrix = {
  auth: ['/api/auth', { 'POST /register': PUBLIC, 'POST /login': PUBLIC, 'GET /me': signedIn, 'POST /logout': signedIn }],
  scam: ['/api/scam', { 'POST /check': PUBLIC, 'POST /screenshot': signedIn }],
  // Open to Meta and Telegram; every call must carry the signature or secret (chatBot.test.js).
  whatsapp: ['/api/whatsapp', { 'GET /webhook': PUBLIC, 'POST /webhook': PUBLIC }],
  telegram: ['/api/telegram', { 'POST /webhook': PUBLIC }],
  directory: ['/api', { 'GET /agencies': PUBLIC, 'GET /corridors': PUBLIC, 'GET /licences/:licenceNo': PUBLIC }],
  assistant: ['/api/assistant', { 'POST /chat': signedIn }],
  pathways: ['/api/pathways', { 'POST /recommend': signedIn }],
  documents: ['/api/documents', {
    'POST /upload': workers, 'POST /seed-demo-case': workers, 'POST /audit': workers, 'POST /simulate-risk': signedIn,
    'PATCH /:id/confirm': ownRecord, 'DELETE /:id': ownRecord, 'GET /my': ownRecord,
  }],
  journeys: ['/api/journeys', {
    'POST /': [...workers, 'admin'], 'GET /': [...workers, 'admin'], 'GET /:id': ownRecord, 'GET /:id/trace': ownRecord,
    'GET /:id/payments': ownRecord, 'POST /:id/payments': ['owner'], 'POST /:id/payments/:milestoneId/approve': ['owner'],
    'PATCH /:id/steps/:stepOrder': ownRecord, 'POST /:id/agency-check': ownRecord, 'POST /:id/simulate-expiry': ownRecord,
  }],
  complaints: ['/api/complaints', {
    'GET /': cases, 'GET /caseworkers': ['admin'], 'GET /notifications': ['caseworker'], 'PATCH /notifications/:id': ['caseworker'],
    'POST /notifications/read-all': ['caseworker'], 'POST /': workers, 'GET /:tracking': cases, 'PATCH /:tracking/assignment': ['admin'],
    'PATCH /:tracking/status': ['caseworker', 'admin'], 'POST /:tracking/response': workers, 'POST /:tracking/evidence': workers,
    'GET /:tracking/evidence/:fileId': cases, 'DELETE /:tracking/evidence/:fileId': workers,
  }],
  risk: ['/api/risk', {
    'GET /': [...workers, 'agency', 'admin'], 'POST /': workers, 'PATCH /:id': ['admin'], 'POST /:id/evidence': workers,
    'GET /:id/evidence/:fileId': [...workers, 'admin'], 'DELETE /:id/evidence/:fileId': workers,
  }],
  sharing: ['/api/sharing', {
    'GET /': [...workers, 'nominee'], 'POST /accept': [...workers, 'nominee'], 'POST /:id/invite': workers, 'DELETE /:id/invite': workers,
  }],
  agencyAccounts: ['/api/agency-accounts', {
    'GET /me': signedIn, 'POST /request': workers, 'GET /': ['admin'], 'POST /:userId/approve': ['admin'], 'POST /:userId/reject': ['admin'],
    'POST /:userId/revoke': ['admin'], 'GET /requests': ['agency', 'admin'], 'POST /requests': ['agency'], 'PATCH /requests/:id': ['admin'],
  }],
  admin: ['/api/admin', {
    'GET /overview': ['admin'], 'GET /audit-logs': ['admin'], 'GET /agencies': ['admin'], 'PATCH /agencies/:id/status': ['admin'], 'PATCH /corridors/:id': ['admin'],
  }],
};

const app = require('../index');
const { tokenIssuer } = require('../middleware/auth');
let server;
let base;
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(resolve => server.close(resolve)));

const example = { tracking: '11111111-1111-4111-8111-111111111111', licenceNo: 'RL-1', stepOrder: '2' };
const urlOf = (mount, route) => mount + route.replace(/:(\w+)/g, (_, name) => example[name] ?? '1').replace(/\/$/, '') + (mount.endsWith('documents') && route === '/my' ? `?workerId=${OWNER}` : '');

test('the table covers every route file and every route in it', () => {
  const routeFiles = fs.readdirSync(path.join(__dirname, '../routes')).map(name => name.replace('.js', '')).sort();
  assert.deepEqual(Object.keys(matrix).sort(), routeFiles);
  for (const [name, [, routes]] of Object.entries(matrix)) {
    const declared = require(`../routes/${name}`).stack.filter(layer => layer.route)
      .flatMap(({ route }) => Object.keys(route.methods).map(method => `${method.toUpperCase()} ${route.path}`));
    assert.deepEqual(Object.keys(routes).sort(), declared.sort(), name);
  }
});

for (const [name, [mount, routes]] of Object.entries(matrix)) {
  test(`${name}: each role gets only what the table allows`, async t => {
    t.mock.method(console, 'error', () => {}); // some handlers fail past the guard because the fake has no rows
    for (const [key, allowed] of Object.entries(routes)) {
      const [method, route] = key.split(' ');
      const call = async user => {
        const headers = { 'content-type': 'application/json' };
        if (user) headers.authorization = `Bearer ${jwt.sign(user, process.env.JWT_SECRET, { issuer: tokenIssuer, expiresIn: '5m' })}`;
        return (await fetch(base + urlOf(mount, route), { method, headers, ...(method !== 'GET' && { body: '{}' }) })).status;
      };
      const anonymous = await call(null);
      if (allowed === PUBLIC) {
        assert.ok(![401, 403].includes(anonymous), `${key} is open, got ${anonymous}`);
        continue;
      }
      assert.equal(anonymous, 401, `${key} without signing in`);
      for (const [who, user] of Object.entries(users)) {
        const status = await call(user);
        if (allowed.includes(who)) assert.ok(![401, 403].includes(status), `${key} as ${who}: expected to pass, got ${status}`);
        else assert.equal(status, 403, `${key} as ${who}`);
      }
    }
  });
}
