const assert = require('node:assert/strict');
const { after, before, describe, test } = require('node:test');

// No database: the pool is replaced before the auth routes load. The fixture accounts use cheap hashes so
// a hundred failed sign-ins stay fast (unknown emails are compared against a deliberately slow hash).
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:9/probashi_test';
process.env.JWT_SECRET = 'rate-limit-test-secret-that-is-long-enough-for-hs256';

const bcrypt = require('bcryptjs');
const express = require('express');
const { pool } = require('../db/pool');

const passwordHash = bcrypt.hashSync('correct horse', 4);
const accounts = ['owner', 'spread', 'forged'].map((name, index) => ({
  id: index + 7, name, email: `${name}@example.test`, role: 'worker', password_hash: passwordHash,
}));
const [owner] = accounts;
pool.query = async (sql, params = []) => {
  if (/FROM probashi_shield\.users WHERE lower\(email\) = \$1/.test(sql)) {
    const rows = accounts.filter(account => account.email === params[0]);
    return { rows, rowCount: rows.length };
  }
  return { rows: [], rowCount: 0 };
};

const authRoutes = require('../routes/auth');

// The app sits behind one proxy hop, as TRUST_PROXY_HOPS=1 configures in index.js.
function appWith(hops) {
  const app = express();
  if (hops) app.set('trust proxy', hops);
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  return app;
}

let server;
let base;
before(async () => {
  server = appWith(1).listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api/auth`;
});
after(() => new Promise(resolve => server.close(resolve)));

function post(path, ip, body = {}) {
  return fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify(body),
  });
}

describe('rate limits behind a proxy', () => {
  test('failed sign-ins lock one address out of one account without locking the owner out elsewhere', async () => {
    const wrong = { email: owner.email, password: 'guess' };
    for (let attempt = 0; attempt < 10; attempt += 1) assert.equal((await post('/login', '203.0.113.5', wrong)).status, 401);
    assert.equal((await post('/login', '203.0.113.5', wrong)).status, 429, 'the guessing address is locked');
    assert.equal((await post('/login', '203.0.113.5', { ...wrong, password: 'correct horse' })).status, 429, 'even with the right password');
    const owners = await post('/login', '198.51.100.9', { email: owner.email, password: 'correct horse' });
    assert.equal(owners.status, 200, 'the owner signs in from another address');
  });

  test('a guess spread across many addresses hits the account-wide ceiling', async () => {
    const target = { email: 'spread@example.test', password: 'guess' };
    let status;
    for (let attempt = 0; attempt < 101; attempt += 1) {
      status = (await post('/login', `192.0.2.${attempt % 50}`, target)).status;
    }
    assert.equal(status, 429);
  });

  test('registration is limited per address, and addresses do not share a bucket', async () => {
    for (let attempt = 0; attempt < 12; attempt += 1) assert.equal((await post('/register', '203.0.113.20')).status, 400);
    assert.equal((await post('/register', '203.0.113.20')).status, 429);
    assert.equal((await post('/register', '203.0.113.21')).status, 400, 'another address has its own bucket');
  });

  test('registration has a ceiling across all addresses', async () => {
    let status;
    for (let attempt = 0; attempt < 300 && status !== 429; attempt += 1) {
      status = (await post('/register', `10.1.${Math.floor(attempt / 10)}.${attempt % 10}`)).status;
    }
    assert.equal(status, 429);
  });

  test('without a trusted proxy hop a forged X-Forwarded-For is ignored', async () => {
    const direct = appWith(0).listen(0);
    await new Promise(resolve => direct.once('listening', resolve));
    const url = `http://127.0.0.1:${direct.address().port}/api/auth/login`;
    const statuses = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const response = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `203.0.113.${100 + attempt}` },
        body: JSON.stringify({ email: 'forged@example.test', password: 'guess' }),
      });
      statuses.push(response.status);
    }
    await new Promise(resolve => direct.close(resolve));
    assert.equal(statuses.at(-1), 429, 'rotating the header does not reset the per-address count');
  });
});
