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

module.exports = { databaseTest, disposableUrl };
