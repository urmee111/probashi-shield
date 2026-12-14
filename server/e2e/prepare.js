// Resets the disposable browser-test database (probashi_shield_test_e2e on the local test server named by
// SAFETY_TEST_DATABASE_URL) to a known synthetic state. Run by the Playwright suite before each project.
// Prints the fixture as JSON on stdout for the tests to use.
const { createHash } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { Client } = require('pg');
const { disposableUrl, ensureAppRole } = require('../test/helpers/database');
const { migrate } = require('../db/migrate');

const database = 'probashi_shield_test_e2e';
// Published demo identities use the published demo password; staff use an E2E-only one.
const demoPassword = 'Password123!';
const staffPassword = 'e2e-only-staff-passphrase';
const confidential = ['E2E-CONFIDENTIAL-ALPHA paid 6 lakh to a broker in Dhaka.', 'E2E-CONFIDENTIAL-BETA passport kept by the agent.'];

async function main() {
  const server = new Client({ connectionString: disposableUrl() });
  await server.connect();
  try {
    await ensureAppRole(server);
    const { rowCount } = await server.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (!rowCount) await server.query(`CREATE DATABASE ${database}`);
  } finally {
    await server.end();
  }

  const db = new Client({ connectionString: disposableUrl(database) });
  await db.connect();
  try {
    await db.query('DROP SCHEMA IF EXISTS probashi_shield CASCADE');
    await migrate(db, { seed: true });
    const [demoHash, staffHash] = await Promise.all([bcrypt.hash(demoPassword, 4), bcrypt.hash(staffPassword, 4)]);
    const users = {};
    for (const [key, name, email, role, hash] of [
      ['rahim', 'Rahim Mia', 'rahim@demo.com', 'worker', demoHash],
      ['karim', 'Karim Uddin', 'karim@demo.com', 'worker', demoHash],
      ['fatema', 'Fatema Begum', 'fatema@demo.com', 'nominee', demoHash],
      ['admin', 'E2E Administrator', 'e2e-admin@example.test', 'admin', staffHash],
      ['caseworker', 'E2E Caseworker', 'e2e-caseworker@example.test', 'caseworker', staffHash],
      ['agency', 'E2E Agency Representative', 'e2e-agency@example.test', 'agency', staffHash],
      ['reporterA', 'E2E Reporter A', 'e2e-reporter-a@example.test', 'worker', staffHash],
      ['reporterB', 'E2E Reporter B', 'e2e-reporter-b@example.test', 'worker', staffHash],
    ]) {
      const { rows: [row] } = await db.query(
        'INSERT INTO probashi_shield.users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id',
        [name, email, hash, role]);
      users[key] = { id: row.id, name, email, password: hash === demoHash ? demoPassword : staffPassword };
    }
    const { rows: [agency] } = await db.query(
      "SELECT id, name, license_no FROM probashi_shield.agencies WHERE license_no = 'DEMO-RL-001'");
    const { rows: [corridor] } = await db.query("SELECT id, country FROM probashi_shield.corridors WHERE country_code = 'MY'");
    await db.query(
      `INSERT INTO probashi_shield.agency_accounts
         (user_id, agency_id, status, verified, verified_at, verified_by, decided_at, statement, representation_method, representation_notes)
       VALUES ($1, $2, 'approved', true, now(), $3, now(), 'Synthetic E2E representative.', 'in_person', 'Synthetic E2E fixture.')`,
      [users.agency.id, agency.id, users.admin.id]);
    // Two corroborated reports with distinct evidence from two reporters: enough to publish one aggregate signal.
    for (const [index, reporter] of [users.reporterA, users.reporterB].entries()) {
      const { rows: [report] } = await db.query(
        `INSERT INTO probashi_shield.risk_reports (reporter_id, agency_id, corridor_id, visa_category, pattern, narrative, status)
         VALUES ($1, $2, $3, 'work', 'overcharge', $4, 'corroborated') RETURNING id`,
        [reporter.id, agency.id, corridor.id, confidential[index]]);
      const content = Buffer.from(`%PDF-1.4 synthetic e2e evidence ${index}`);
      await db.query(
        `INSERT INTO probashi_shield.safety_evidence (report_id, sha256, extension, content) VALUES ($1, $2, 'pdf', $3)`,
        [report.id, createHash('sha256').update(content).digest('hex'), content]);
    }
    // One synthetic snapshot of the official registry, for the public licence check.
    const { rows: [snapshot] } = await db.query(
      `INSERT INTO probashi_shield.registry_snapshots (source, source_url, outcome, agency_count)
       VALUES ('raims', 'https://example.test/registry', 'ok', 1) RETURNING id`);
    await db.query(
      `INSERT INTO probashi_shield.registry_licences (licence_no, name, status, valid_until, first_seen_snapshot_id, last_seen_snapshot_id)
       VALUES ('RL0001', 'E2E Synthetic Overseas', 'Active', '2099-01-01', $1, $1)`, [snapshot.id]);
    process.stdout.write(JSON.stringify({ users, agency, corridor, confidential }));
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error('E2E database preparation failed:', error.message);
  process.exitCode = 1;
});
