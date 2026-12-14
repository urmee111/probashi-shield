const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { databaseTest, disposableUrl, ensureAppRole } = require('./helpers/database');

const tables = ['agencies', 'agency_accounts', 'agency_requests', 'agency_status_events', 'audit_checks', 'audit_logs', 'caseworker_notifications', 'complaints', 'corridors', 'documents',
  'journey_consents', 'journey_steps', 'journeys', 'payment_milestones', 'public_check_counts', 'registry_licence_changes', 'registry_licences', 'registry_snapshots', 'revoked_tokens', 'risk_reports', 'safety_evidence', 'schema_migrations', 'users'];

test('migrations install fresh, upgrade the November production schema, and are idempotent', databaseTest, async t => {
  const { Client } = require('pg');
  const { migrate } = require('../db/migrate');
  const fixture = name => readFile(path.join(__dirname, 'fixtures', name), 'utf8');
  const server = new Client({ connectionString: disposableUrl() });
  await server.connect();
  t.after(() => server.end());

  async function emptyDatabase(name) {
    await server.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await server.query(`CREATE DATABASE ${name}`);
    const client = new Client({ connectionString: disposableUrl(name) });
    await client.connect();
    t.after(() => client.end());
    return client;
  }

  // Columns, constraints and indexes, so a fresh install and an upgraded database can be compared exactly.
  async function shape(db) {
    const { rows: columns } = await db.query(
      `SELECT table_name, column_name, data_type, is_nullable, column_default, is_generated
       FROM information_schema.columns WHERE table_schema = 'probashi_shield' ORDER BY table_name, column_name`);
    const { rows: constraints } = await db.query(
      `SELECT conrelid::regclass::text AS table_name, conname, pg_get_constraintdef(oid) AS definition
       FROM pg_constraint WHERE connamespace = 'probashi_shield'::regnamespace ORDER BY 1, 2`);
    const { rows: indexes } = await db.query(
      "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'probashi_shield' ORDER BY 1");
    return { columns, constraints, indexes };
  }

  async function security(db) {
    const { rows: policies } = await db.query("SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'probashi_shield'");
    const { rows: rls } = await db.query(
      `SELECT relname FROM pg_class WHERE relnamespace = 'probashi_shield'::regnamespace
       AND relkind = 'r' AND (relrowsecurity OR relforcerowsecurity)`);
    return { policies, rls: rls.map(row => row.relname) };
  }

  const directoryCounts = async db => (await db.query(
    `SELECT (SELECT count(*) FROM probashi_shield.agencies)::int AS agencies,
            (SELECT count(*) FROM probashi_shield.corridors)::int AS corridors`)).rows[0];

  const fresh = await emptyDatabase('probashi_shield_test_fresh');
  const upgrade = await emptyDatabase('probashi_shield_test_upgrade');

  await t.test('fresh install succeeds, then a second run changes nothing', async () => {
    await migrate(fresh, { seed: true });
    const { rows } = await fresh.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'probashi_shield' ORDER BY 1");
    assert.deepEqual(rows.map(row => row.table_name), tables);
    const before = { shape: await shape(fresh), counts: await directoryCounts(fresh) };
    await migrate(fresh, { seed: true });
    assert.deepEqual({ shape: await shape(fresh), counts: await directoryCounts(fresh) }, before);
    assert.deepEqual(await security(fresh), { policies: [], rls: [] });
    // Each migration file is recorded once per content hash; a rerun only updates when it last ran.
    const { createHash } = require('node:crypto');
    const { rows: history } = await fresh.query(
      'SELECT file, sha256, first_applied_at < last_applied_at AS rerun FROM probashi_shield.schema_migrations ORDER BY file');
    const expected = await Promise.all(['safety.sql', 'schema.sql'].map(async file => ({
      file, sha256: createHash('sha256').update((await readFile(path.join(__dirname, '..', 'db', file), 'utf8')).replace(/\r\n/g, '\n')).digest('hex'), rerun: true,
    })));
    assert.deepEqual(history, expected);
  });

  await t.test('November production schema upgrades in place and keeps every existing record', async () => {
    await upgrade.query(await fixture('production-2026-11-schema.sql'));
    await upgrade.query(await fixture('production-2026-11-seed.sql'));
    // November-era records, written the way the November API wrote them.
    await upgrade.query(`
      INSERT INTO probashi_shield.users (id, name, email, password_hash, role) VALUES
        (101, 'November worker', 'worker-nov@example.test', 'hash-a', 'worker'),
        (102, 'November admin', 'admin-nov@example.test', 'hash-b', 'admin');
      INSERT INTO probashi_shield.documents (id, worker_id, document_type, sha256, extracted_data, extraction_status)
        VALUES (201, 101, 'receipt', repeat('a', 64), '{"amountPaidBdt": 90000}', 'confirmed');
      INSERT INTO probashi_shield.audit_checks (document_id, check_type, rule_version, result, details)
        VALUES (201, 'fee_cap', 'v1', 'failed', '{"verdict": "Red"}');
      INSERT INTO probashi_shield.journeys (id, worker_id, corridor_id, agency_id)
        SELECT 301, 101, c.id, a.id FROM probashi_shield.corridors c, probashi_shield.agencies a
        WHERE c.country_code = 'MY' AND a.license_no = 'DEMO-RL-001';
      INSERT INTO probashi_shield.journey_steps (journey_id, step_name, status, completed_at, expires_at)
        SELECT 301, name, CASE WHEN ord <= 2 THEN 'passed' ELSE 'pending' END,
               CASE WHEN ord <= 2 THEN '2026-11-20T00:00:00Z'::timestamptz END,
               CASE WHEN ord = 2 THEN '2027-02-18T00:00:00Z'::timestamptz END
        FROM unnest(ARRAY['agency_verification', 'medical', 'police_clearance', 'training',
                          'immigration_clearance', 'visa', 'flight']) WITH ORDINALITY AS s(name, ord);
      INSERT INTO probashi_shield.audit_logs (actor_id, target_user_id, action, entity_type, entity_id, details)
        VALUES (101, 101, 'JOURNEY_CREATED', 'journey', 301, '{"agencyId": 1}');
    `);
    const snapshot = async () => {
      const rows = {};
      for (const table of ['users', 'documents', 'audit_checks', 'journeys', 'journey_steps', 'audit_logs']) {
        rows[table] = (await upgrade.query(
          `SELECT to_jsonb(t) AS row FROM probashi_shield.${table} t ORDER BY id`)).rows.map(({ row }) => row);
      }
      rows.directory = await directoryCounts(upgrade);
      return rows;
    };
    const before = await snapshot();

    await migrate(upgrade, { seed: true });
    await migrate(upgrade, { seed: true });

    const after = await snapshot();
    const pick = (rows, keys) => rows.map(row => Object.fromEntries(keys.map(key => [key, row[key]])));
    assert.deepEqual(pick(after.users, ['id', 'email', 'password_hash', 'role']), pick(before.users, ['id', 'email', 'password_hash', 'role']));
    assert.deepEqual(after.documents, before.documents);
    assert.deepEqual(after.audit_checks, before.audit_checks);
    assert.deepEqual(after.audit_logs, before.audit_logs);
    assert.deepEqual(pick(after.journeys, ['id', 'worker_id', 'corridor_id', 'agency_id', 'overall_status']),
      pick(before.journeys, ['id', 'worker_id', 'corridor_id', 'agency_id', 'overall_status']));
    assert.deepEqual(pick(after.journey_steps, ['id', 'step_name', 'status', 'completed_at', 'expires_at']),
      pick(before.journey_steps, ['id', 'step_name', 'status', 'completed_at', 'expires_at']));
    assert.deepEqual(after.directory, before.directory);
    // The upgraded database has exactly the structure of a fresh install.
    assert.deepEqual(await shape(upgrade), await shape(fresh));
    // The new roles are accepted after the upgrade.
    await upgrade.query(`INSERT INTO probashi_shield.users (name, email, password_hash, role)
      VALUES ('Agency login', 'agency-nov@example.test', 'hash-c', 'agency')`);
    // So is the promise document type.
    await upgrade.query(`INSERT INTO probashi_shield.documents (worker_id, document_type, sha256, extracted_data, extraction_status)
      VALUES (101, 'verbal_promise', repeat('b', 64), '{}', 'confirmed')`);
  });

  await t.test('policies from the unreleased RLS revision are removed and the Data API roles are locked out', async () => {
    for (const role of ['anon', 'authenticated']) {
      await upgrade.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}')
        THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
      await upgrade.query(`GRANT USAGE ON SCHEMA probashi_shield TO ${role}`);
      await upgrade.query(`GRANT SELECT ON ALL TABLES IN SCHEMA probashi_shield TO ${role}`);
    }
    // Recreate the state commit 52bb76a left behind on a database that already had the December tables.
    await upgrade.query(`
      ALTER TABLE probashi_shield.journeys ENABLE ROW LEVEL SECURITY;
      ALTER TABLE probashi_shield.safety_evidence ENABLE ROW LEVEL SECURITY;
      CREATE POLICY worker_journeys ON probashi_shield.journeys
        FOR ALL USING (current_setting('app.role', true) = 'admin');
      CREATE POLICY worker_evidence ON probashi_shield.safety_evidence
        FOR ALL USING (current_setting('app.role', true) = 'admin');`);
    assert.equal((await security(upgrade)).policies.length, 2);

    await migrate(upgrade);

    assert.deepEqual(await security(upgrade), { policies: [], rls: [] });
    for (const role of ['anon', 'authenticated']) {
      await upgrade.query(`SET ROLE ${role}`);
      try {
        await assert.rejects(upgrade.query('SELECT 1 FROM probashi_shield.users LIMIT 1'), { code: '42501' });
      } finally {
        await upgrade.query('RESET ROLE');
      }
    }
  });

  await t.test('deadlines that 52bb76a stored as expiry on unfinished stages become target dates', async () => {
    await upgrade.query(`UPDATE probashi_shield.journey_steps SET expires_at = '2027-01-15T00:00:00Z', due_at = NULL
      WHERE journey_id = 301 AND step_name IN ('police_clearance', 'training')`);
    await upgrade.query(`UPDATE probashi_shield.journey_steps SET status = 'in_progress'
      WHERE journey_id = 301 AND step_name = 'training'`);
    await migrate(upgrade);
    await migrate(upgrade);
    const { rows } = await upgrade.query(
      `SELECT step_name, status, expires_at, due_at FROM probashi_shield.journey_steps
       WHERE journey_id = 301 AND step_order <= 4 ORDER BY step_order`);
    const iso = value => value && value.toISOString();
    assert.deepEqual(rows.map(row => [row.step_name, row.status, iso(row.expires_at), iso(row.due_at)]), [
      ['agency_verification', 'passed', null, null],
      ['medical', 'passed', '2027-02-18T00:00:00.000Z', null],
      ['police_clearance', 'pending', null, '2027-01-15T00:00:00.000Z'],
      ['training', 'in_progress', null, '2027-01-15T00:00:00.000Z'],
    ]);
  });

  await t.test('a failed migration leaves the database unchanged', async () => {
    const before = await shape(fresh);
    await fresh.query("ALTER TABLE probashi_shield.users ADD COLUMN migration_probe TEXT");
    await fresh.query("INSERT INTO probashi_shield.users (name, email, password_hash, role, migration_probe) VALUES ('Probe', 'probe@example.test', 'x', 'worker', 'x')");
    // A row the role constraint rejects makes safety.sql fail part-way through.
    await fresh.query('ALTER TABLE probashi_shield.users DROP CONSTRAINT users_role_check');
    await fresh.query("UPDATE probashi_shield.users SET role = 'legacy' WHERE email = 'probe@example.test'");
    await assert.rejects(migrate(fresh), { code: '23514' });
    assert.equal((await fresh.query("SELECT count(*)::int AS n FROM pg_constraint WHERE conname = 'users_role_check'")).rows[0].n, 0);
    await fresh.query("DELETE FROM probashi_shield.users WHERE email = 'probe@example.test'");
    await fresh.query('ALTER TABLE probashi_shield.users DROP COLUMN migration_probe');
    await migrate(fresh);
    assert.deepEqual(await shape(fresh), before);
  });

  await t.test('the audit log is append-only, and the probashi_app role is limited to rows', async () => {
    const { rows: [person] } = await fresh.query(
      "INSERT INTO probashi_shield.users (name, email, password_hash, role) VALUES ('Leaver', 'leaver@example.test', 'x', 'worker') RETURNING id");
    const { rows: [entry] } = await fresh.query(
      `INSERT INTO probashi_shield.audit_logs (actor_id, target_user_id, action, entity_type, entity_id, details)
       VALUES ($1, $1, 'FIXTURE', 'user', $1, '{"kept":true}') RETURNING id`, [person.id]);
    const refused = { code: '42501', message: /append-only/ };
    await assert.rejects(fresh.query("UPDATE probashi_shield.audit_logs SET action = 'EDITED' WHERE id = $1", [entry.id]), refused);
    await assert.rejects(fresh.query('UPDATE probashi_shield.audit_logs SET actor_id = NULL WHERE id = $1', [entry.id]), refused);
    await assert.rejects(fresh.query('DELETE FROM probashi_shield.audit_logs WHERE id = $1', [entry.id]), refused);
    await assert.rejects(fresh.query('TRUNCATE probashi_shield.audit_logs CASCADE'), refused);
    // Deleting a user keeps their audit entries and only removes the link to the account.
    await fresh.query('DELETE FROM probashi_shield.users WHERE id = $1', [person.id]);
    const { rows: [kept] } = await fresh.query('SELECT actor_id, target_user_id, action, details FROM probashi_shield.audit_logs WHERE id = $1', [entry.id]);
    assert.deepEqual(kept, { actor_id: null, target_user_id: null, action: 'FIXTURE', details: { kept: true } });
    // The demo reset's explicit opt-in is the only way to clear it (rolled back here).
    await fresh.query('BEGIN');
    await fresh.query("SET LOCAL probashi_shield.allow_audit_reset = 'on'");
    await fresh.query('TRUNCATE probashi_shield.audit_logs CASCADE');
    await fresh.query('ROLLBACK');
    assert.equal((await fresh.query('SELECT count(*)::int AS n FROM probashi_shield.audit_logs WHERE id = $1', [entry.id])).rows[0].n, 1);

    await ensureAppRole(server);
    await migrate(fresh);
    await fresh.query('SET ROLE probashi_app');
    try {
      await fresh.query('SELECT count(*) FROM probashi_shield.users');
      await fresh.query("INSERT INTO probashi_shield.audit_logs (action, entity_type, entity_id) VALUES ('APP_ROLE_PROBE', 'user', 1)");
      for (const statement of [
        'SELECT 1 FROM probashi_shield.schema_migrations',
        "UPDATE probashi_shield.audit_logs SET action = 'EDITED'",
        'DELETE FROM probashi_shield.audit_logs',
        'TRUNCATE probashi_shield.journeys CASCADE',
        'CREATE TABLE probashi_shield.app_role_probe (id int)',
        'ALTER TABLE probashi_shield.users ADD COLUMN app_role_probe int',
        'DROP TRIGGER audit_logs_append_only_rows ON probashi_shield.audit_logs',
      ]) {
        await assert.rejects(fresh.query(statement), { code: '42501' }, statement);
      }
    } finally {
      await fresh.query('RESET ROLE');
    }
  });
});
