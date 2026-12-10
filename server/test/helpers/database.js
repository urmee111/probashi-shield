const assert = require('node:assert/strict');

// PostgreSQL integration tests run only against a disposable local database named probashi_shield_test.
// Locally they skip when SAFETY_TEST_DATABASE_URL is unset. CI sets REQUIRE_DB_TESTS=true, which turns a
// missing database into a failure, so the suite can never pass by silently skipping.
const connection = process.env.SAFETY_TEST_DATABASE_URL;
const required = process.env.REQUIRE_DB_TESTS === 'true';
const databaseTest = {
  skip: !connection && !required ? 'Set SAFETY_TEST_DATABASE_URL to run the PostgreSQL integration tests.' : false,
};

// Returns the URL of a database on the same disposable local server. Other databases it names must
// start with probashi_shield_test so a misconfigured URL can never reach a shared or production server.
function disposableUrl(name = 'probashi_shield_test') {
  assert.ok(connection, 'REQUIRE_DB_TESTS=true but SAFETY_TEST_DATABASE_URL is not set.');
  const url = new URL(connection);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.pathname === '/probashi_shield_test',
    'Use a disposable local database named probashi_shield_test.');
  assert.match(name, /^probashi_shield_test(_[a-z0-9_]+)?$/);
  url.pathname = `/${name}`;
  return url.toString();
}

// The least-privilege login the API is meant to use (see the probashi_app block in safety.sql). Roles belong
// to the whole server, so test files running in parallel may race to create it; the loser's error is ignored.
const appRolePassword = 'disposable-test-app-role';
async function ensureAppRole(client) {
  try {
    await client.query(`CREATE ROLE probashi_app LOGIN PASSWORD '${appRolePassword}'`);
  } catch (error) {
    if (!['42710', '23505'].includes(error.code)) throw error;
  }
}

function appRoleUrl(name) {
  const url = new URL(disposableUrl(name));
  url.username = 'probashi_app';
  url.password = appRolePassword;
  return url.toString();
}

module.exports = { databaseTest, disposableUrl, ensureAppRole, appRoleUrl };
