const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const jwt = require('jsonwebtoken');

const { databaseTest, disposableUrl, ensureAppRole, appRoleUrl } = require('./helpers/database');

test('safety workflows over HTTP and PostgreSQL', databaseTest, async t => {
  // Migrations run as the schema owner; the API and every fixture query below run as the least-privilege
  // probashi_app role, so a route that needs more than row access fails this suite.
  const { Client } = require('pg');
  const { migrate } = require('../db/migrate');
  const owner = new Client({ connectionString: disposableUrl() });
  await owner.connect();
  t.after(() => owner.end());
  await ensureAppRole(owner);
  const migrateDatabase = options => migrate(owner, options);
  await migrateDatabase({ seed: true });
  process.env.DATABASE_URL = appRoleUrl();
  process.env.JWT_SECRET = 'local-safety-integration-fixture-signing-secret';
  process.env.DEMO_MODE = 'true';
  delete process.env.GEMINI_API_KEY;
  const { pool } = require('../db/pool');
  process.env.GEMINI_API_KEY = '';
  t.after(() => pool.end());
  const app = require('../index');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}/api`;
  const fixture = randomUUID();


  async function user(name, role) {
    const { rows: [record] } = await pool.query(
      `INSERT INTO probashi_shield.users (name, email, password_hash, role) VALUES ($1, $2, 'fixture', $3)
      RETURNING id, email, role`, [name, `${name}+${fixture}@example.test`, role],
    );
    return record;
  }
  const worker = await user('worker', 'worker');
  const other = await user('second', 'worker');
  const nominee = await user('family', 'worker');
  const admin = await user('admin', 'admin');
  const caseworker = await user('handler', 'caseworker');
  const anotherCaseworker = await user('unassigned', 'caseworker');
  const { rows: [agency] } = await pool.query(
    `INSERT INTO probashi_shield.agencies (name, license_no, status) VALUES ($1, $2, 'verified') RETURNING id`,
    ['Synthetic test agency', fixture],
  );
  const { rows: [corridor] } = await pool.query("SELECT id FROM probashi_shield.corridors WHERE country_code = 'MY'");
  const { rows: [legacy] } = await pool.query(
    `INSERT INTO probashi_shield.journeys (worker_id, nominee_id, agency_id, corridor_id)
     VALUES ($1, $2, $3, $4) RETURNING id`, [worker.id, nominee.id, agency.id, corridor.id],
  );
  await migrateDatabase();

  async function call(actor, method, url, expected, body) {
    const headers = {};
    if (actor) headers.authorization = `Bearer ${jwt.sign(actor, process.env.JWT_SECRET, { issuer: 'shottikina', expiresIn: '5m' })}`;
    if (body && !(body instanceof FormData)) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const response = await fetch(origin + url, { method, headers, body });
    const isFile = response.headers.get('content-type')?.startsWith('application/octet-stream');
    const data = isFile ? await response.text() : await response.json().catch(() => null);
    assert.ok([expected].flat().includes(response.status), `${method} ${url}: got ${response.status}, expected ${expected}: ${JSON.stringify(data)}`);
    return { data, headers: response.headers, status: response.status };
  }

  const attachment = (text, mime = 'application/pdf') => {
    const form = new FormData();
    form.set('file', new Blob([text], { type: mime }), 'synthetic.pdf');
    return form;
  };

  await t.test('only tokens signed under the current name are accepted', async () => {
    const asIssuer = async issuer => (await fetch(`${origin}/journeys`, { headers: {
      authorization: `Bearer ${jwt.sign(worker, process.env.JWT_SECRET, { issuer, expiresIn: '5m' })}` } })).status;
    assert.equal(await asIssuer('shottikina'), 200);
    assert.equal(await asIssuer('probashi-shield'), 401);
    assert.equal(await asIssuer('someone-else'), 401);
  });

  await t.test('evidence review, duplicate handling, privacy threshold and directory integration', async () => {
    const input = { agencyId: agency.id, corridorId: corridor.id, visaCategory: 'work', pattern: 'overcharge',
      narrative: 'Synthetic fee conversation for the integration test.' };
    const concurrent = await Promise.all([0, 1].map(() => call(worker, 'POST', '/risk', [201, 409], input)));
    assert.deepEqual(concurrent.map(result => result.status).sort(), [201, 409]);
    const first = concurrent.find(result => result.status === 201).data;
    await call(worker, 'POST', '/risk', 409, input);
    await call(worker, 'POST', '/risk', 400, { ...input, pattern: 'bad' });
    await call(worker, 'PATCH', `/risk/${first.id}`, 403, { status: 'corroborated' });
    await call(admin, 'PATCH', `/risk/${first.id}`, 409, { status: 'corroborated', reason: 'Evidence compared with a second source.' });
    await call(worker, 'POST', `/risk/${first.id}/evidence`, 415, attachment('invalid signature'));
    const { data: file } = await call(worker, 'POST', `/risk/${first.id}/evidence`, 201, attachment('%PDF-1.4 fixture A'));
    await call(worker, 'POST', `/risk/${first.id}/evidence`, 409, attachment('%PDF-1.4 fixture A'));
    await call(other, 'GET', `/risk/${first.id}/evidence/${file.id}`, 404);
    const download = await call(admin, 'GET', `/risk/${first.id}/evidence/${file.id}`, 200);
    assert.equal(download.data, '%PDF-1.4 fixture A');
    assert.match(download.headers.get('content-disposition'), /^attachment;/);
    assert.equal(download.headers.get('cache-control'), 'no-store');
    const { data: queue } = await call(admin, 'GET', '/risk', 200);
    assert.equal(queue.reports.find(report => report.id === first.id).related_count, 1);
    assert.ok(!Object.hasOwn(queue.reports.find(report => report.id === first.id), 'reporter_id'));
    const review = id => call(admin, 'PATCH', `/risk/${id}`, 200, { status: 'corroborated', reason: 'Compared the redacted payment evidence.' });
    await review(first.id);
    const getAgency = async () => (await call(null, 'GET', `/agencies?search=${fixture}`, 200)).data.agencies[0];
    assert.deepEqual((await getAgency()).riskSignals, []);
    const { data: second } = await call(other, 'POST', '/risk', 201, input);
    await call(other, 'POST', `/risk/${second.id}/evidence`, 201, attachment('%PDF-1.4 fixture B'));
    await review(second.id);
    const shown = await getAgency();
    assert.equal(shown.status, 'verified');
    assert.equal(shown.riskSignals[0].report_count, 2);
    const { data: paths } = await call(worker, 'POST', '/pathways/recommend', 200,
      { preferredCountry: 'Malaysia', minSalaryBdt: 35000, maxFeeBdt: 100000 });
    assert.equal(paths.pathways.find(result => result.agency.id === agency.id).riskSignals[0].report_count, 2);
    const { data: audit } = await call(admin, 'GET', '/admin/audit-logs?action=RISK_REPORT_SUBMITTED', 200);
    const submission = audit.logs.find(entry => entry.entity_id === first.id);
    assert.equal(submission.actor, null);
    assert.equal(submission.actor_redacted, true);
    await call(admin, 'PATCH', `/risk/${second.id}`, 200, { status: 'dismissed', reason: 'The second document was withdrawn.' });
    assert.deepEqual((await getAgency()).riskSignals, []);
    await review(second.id);
    await call(other, 'DELETE', `/risk/${first.id}/evidence/${file.id}`, 404);
    await call(worker, 'DELETE', `/risk/${first.id}/evidence/${file.id}`, 204);
    await call(admin, 'GET', `/risk/${first.id}/evidence/${file.id}`, 404);
    assert.deepEqual((await getAgency()).riskSignals, []);
    const { data: ownReports } = await call(worker, 'GET', '/risk', 200);
    assert.equal(ownReports.reports.find(report => report.id === first.id).status, 'pending');
  });

  await t.test('directory search, filter, sort and validation; corridor filters; overcharge aggregation; duplicate documents', async () => {
    const token = `dir-${fixture}`;
    await pool.query(
      `INSERT INTO probashi_shield.agencies (name, license_no, status, risk_score) VALUES
         ($1, $2, 'verified', 10), ($3, $4, 'flagged', 80), ($5, $6, 'revoked', NULL)`,
      [`Beta ${token}`, `${token}-1`, `alpha ${token}`, `${token}-2`, `Gamma ${token}`, `${token}-3`]);
    const agencies = async query => (await call(null, 'GET', `/agencies?${new URLSearchParams(query)}`, 200)).data.agencies;
    // Search matches name or licence, ignoring case; name sort ignores case too.
    assert.deepEqual((await agencies({ search: token.toUpperCase() })).map(row => row.name),
      [`alpha ${token}`, `Beta ${token}`, `Gamma ${token}`]);
    assert.deepEqual((await agencies({ search: `${token}-2` })).map(row => row.license_no), [`${token}-2`]);
    assert.deepEqual((await agencies({ search: token, order: 'desc' })).map(row => row.name),
      [`Gamma ${token}`, `Beta ${token}`, `alpha ${token}`]);
    // LIKE wildcards in a search are literal characters.
    for (const wildcard of ['%', '_', '!']) {
      assert.ok((await agencies({ search: wildcard })).every(row => `${row.name}${row.license_no}`.includes(wildcard)), wildcard);
    }
    assert.deepEqual((await agencies({ search: token, status: 'flagged' })).map(row => row.status), ['flagged']);
    assert.deepEqual((await agencies({ search: token, status: 'revoked' })).map(row => row.license_no), [`${token}-3`]);
    // Risk sort: unscored agencies come first ascending and last descending.
    assert.deepEqual((await agencies({ search: token, sortBy: 'risk_score' })).map(row => row.risk_score), [null, 10, 80]);
    assert.deepEqual((await agencies({ search: token, sortBy: 'risk_score', order: 'desc' })).map(row => row.risk_score), [80, 10, null]);
    for (const query of ['status=pending', 'sortBy=id', 'order=up', 'search=', `search=${'x'.repeat(201)}`, 'page=2', 'search=a&search=b']) {
      await call(null, 'GET', `/agencies?${query}`, 400);
    }

    // Corridors: country ignores case; fee and salary filters are inclusive; the stats describe the filtered rows.
    const corridors = async query => (await call(null, 'GET', `/corridors?${new URLSearchParams(query)}`, 200)).data;
    const all = await corridors({});
    assert.equal(all.stats.totalCorridors, all.corridors.length);
    // Corridors without a published cap are left out of the average rather than counted as zero.
    const caps = all.corridors.map(row => row.max_legal_fee_bdt).filter(value => value !== null).map(Number);
    assert.ok(Math.abs(all.stats.averageLegalFeeCapBdt - caps.reduce((sum, value) => sum + value, 0) / caps.length) < 0.01);
    const malaysia = await corridors({ country: 'MALAYSIA' });
    assert.ok(malaysia.corridors.length > 0 && malaysia.corridors.every(row => row.country === 'Malaysia'));
    const cap = Number(malaysia.corridors[0].max_legal_fee_bdt);
    assert.ok((await corridors({ maxFee: String(cap) })).corridors.some(row => row.id === malaysia.corridors[0].id));
    assert.ok((await corridors({ maxFee: String(cap) })).corridors.every(row => Number(row.max_legal_fee_bdt) <= cap));
    const floor = Number(malaysia.corridors[0].min_expected_salary_bdt);
    assert.ok((await corridors({ minSalary: String(floor) })).corridors.every(row => Number(row.min_expected_salary_bdt) >= floor));
    const none = await corridors({ country: `Nowhere ${fixture}` });
    assert.deepEqual(none, { corridors: [], stats: { totalCorridors: 0, averageLegalFeeCapBdt: null } });
    for (const query of ['maxFee=-1', 'maxFee=1e5', 'minSalary=12.345', 'country=', 'sort=fee']) {
      await call(null, 'GET', `/corridors?${query}`, 400);
    }

    // Duplicate documents: the same content twice is refused for that worker only, for typed fields and files alike.
    const fields = { employer_name: 'Synthetic Duplicate Works', agency_name: 'Synthetic test agency', agency_license: fixture,
      destination_country: 'Malaysia', job_title: 'Factory worker', has_salary_clause: true, is_blurry_or_unclear: false };
    const { data: stored } = await call(other, 'POST', '/documents/upload', 201, { doc_type: 'job_offer', manualData: fields });
    await call(other, 'POST', '/documents/upload', 409, { doc_type: 'job_offer', manualData: { ...fields } });
    // Key order does not make a different document.
    await call(other, 'POST', '/documents/upload', 409,
      { doc_type: 'job_offer', manualData: Object.fromEntries(Object.entries(fields).reverse()) });
    await call(other, 'POST', '/documents/upload', 201, { doc_type: 'job_offer', manualData: { ...fields, job_title: 'Machine operator' } });
    const scan = () => {
      const form = new FormData();
      form.set('doc_type', 'receipt');
      form.set('manualData', JSON.stringify({ agency_name: 'Synthetic test agency', total_fee_bdt: 150000 }));
      form.set('file', new Blob([`%PDF-1.4 receipt ${fixture}`], { type: 'application/pdf' }), 'receipt.pdf');
      return form;
    };
    await call(other, 'POST', '/documents/upload', 201, scan());
    await call(other, 'POST', '/documents/upload', 409, scan());
    await call(nominee, 'POST', '/documents/upload', 201, scan());
    const { rows: [{ count: duplicates }] } = await pool.query(
      'SELECT count(*)::int FROM probashi_shield.documents WHERE worker_id = $1', [other.id]);
    assert.equal(duplicates, 3);
    // Uploads are checked by content, not by the name or type the client claims, and the file itself is never
    // kept: only its hash and the confirmed fields.
    const disguised = new FormData();
    disguised.set('doc_type', 'receipt');
    disguised.set('allowExternalProcessing', 'true');
    disguised.set('file', new Blob(['<html><script>alert(1)</script></html>'], { type: 'application/pdf' }), 'receipt.pdf');
    assert.equal((await call(other, 'POST', '/documents/upload', 400, disguised)).data.code, 'INVALID_DOCUMENT_FILE');
    const oversized = new FormData();
    oversized.set('doc_type', 'receipt');
    oversized.set('file', new Blob([Buffer.alloc(10 * 1024 * 1024 + 1, 0x25)], { type: 'application/pdf' }), 'big.pdf');
    await call(other, 'POST', '/documents/upload', 413, oversized);
    const { rows: [kept] } = await pool.query(
      `SELECT count(*) FILTER (WHERE file_path IS NOT NULL)::int AS paths,
              count(*) FILTER (WHERE extracted_data::text LIKE '%PDF-1.4%')::int AS bytes
       FROM probashi_shield.documents WHERE worker_id = $1`, [other.id]);
    assert.deepEqual(kept, { paths: 0, bytes: 0 });

    // Overcharge by country: averages and maxima use numeric multiples only, and every audit is counted.
    const country = `Testland ${fixture}`;
    await pool.query(
      `INSERT INTO probashi_shield.audit_checks (document_id, check_type, rule_version, result, details) VALUES
         ($1, 'document_forensics', 'test', 'failed', jsonb_build_object('destinationCountry', $2::text, 'overchargeMultiple', 2)),
         ($1, 'document_forensics', 'test', 'failed', jsonb_build_object('destinationCountry', $2::text, 'overchargeMultiple', 4.5)),
         ($1, 'document_forensics', 'test', 'needs_review', jsonb_build_object('destinationCountry', $2::text, 'overchargeMultiple', 'n/a')),
         ($1, 'other_check', 'test', 'failed', jsonb_build_object('destinationCountry', $2::text, 'overchargeMultiple', 99))`,
      [stored.document.id, country]);
    const { data: overview } = await call(admin, 'GET', '/admin/overview', 200);
    assert.deepEqual(overview.audits.overchargeByCountry.find(row => row.country === country),
      { country, audits: 3, avgOverchargeMultiple: 3.25, maxOverchargeMultiple: 4.5 });
    await call(worker, 'GET', '/admin/overview', 403);
  });

  await t.test('published demo identities and the demo password never unlock a privileged role', async () => {
    const bcrypt = require('bcryptjs');
    const demoHash = await bcrypt.hash('Password123!', 4);
    const strongHash = await bcrypt.hash('a-long-unpublished-passphrase', 4);
    const account = async (email, role, hash) => (await pool.query(
      `INSERT INTO probashi_shield.users (name, email, password_hash, role) VALUES ('Fixture', $1, $2, $3) RETURNING id`,
      [email, hash, role])).rows[0];
    const login = (email, password, expected) => call(null, 'POST', '/auth/login', expected, { email, password });
    for (const role of ['admin', 'caseworker', 'agency']) {
      const email = `${role}-demo-password+${fixture}@example.test`;
      const { id } = await account(email, role, demoHash);
      const { data } = await login(email, 'Password123!', 403);
      assert.equal(data.token, undefined);
      const { rows } = await pool.query(
        "SELECT details FROM probashi_shield.audit_logs WHERE action = 'PRIVILEGED_DEMO_PASSWORD_REFUSED' AND target_user_id = $1", [id]);
      assert.deepEqual(rows.map(row => row.details.role), [role]);
    }
    // Any @demo.com identity is refused privileged roles, even with a strong password and a valid token.
    const demoAdmin = `admin-${fixture.slice(0, 8)}@demo.com`;
    const { id: demoAdminId } = await account(demoAdmin, 'admin', strongHash);
    await login(demoAdmin, 'a-long-unpublished-passphrase', 401);
    await call({ id: demoAdminId, email: demoAdmin, role: 'admin' }, 'GET', '/admin/overview', 401);
    // Controls: a privileged account with its own password, and a synthetic worker with the demo password.
    const realAdmin = `admin-strong+${fixture}@example.test`;
    await account(realAdmin, 'admin', strongHash);
    assert.ok((await login(realAdmin, 'a-long-unpublished-passphrase', 200)).data.token);
    const demoWorker = `worker-${fixture.slice(0, 8)}@demo.com`;
    await account(demoWorker, 'worker', demoHash);
    assert.equal((await login(demoWorker, 'Password123!', 200)).data.user.role, 'worker');
  });

  await t.test('signing out revokes that token only; raising session_version ends every session', async () => {
    const bcrypt = require('bcryptjs');
    const email = `session+${fixture}@example.test`;
    await pool.query("INSERT INTO probashi_shield.users (name, email, password_hash, role) VALUES ('Session', $1, $2, 'worker')",
      [email, await bcrypt.hash('session-passphrase', 4)]);
    const signIn = async () => (await call(null, 'POST', '/auth/login', 200, { email, password: 'session-passphrase' })).data.token;
    const as = async (token, method, url) => (await fetch(origin + url, { method, headers: { authorization: `Bearer ${token}` } })).status;
    const first = await signIn();
    const second = await signIn();
    assert.equal(await as(first, 'GET', '/auth/me'), 200);
    assert.equal(await as(first, 'POST', '/auth/logout'), 204);
    assert.equal(await as(first, 'GET', '/auth/me'), 401, 'the signed-out token');
    assert.equal(await as(first, 'POST', '/auth/logout'), 401);
    assert.equal(await as(second, 'GET', '/auth/me'), 200, 'another session of the same account');
    await pool.query('UPDATE probashi_shield.users SET session_version = session_version + 1 WHERE email = $1', [email]);
    assert.equal(await as(second, 'GET', '/auth/me'), 401, 'every earlier session ends');
    const third = await signIn();
    assert.equal(await as(third, 'GET', '/auth/me'), 200, 'a new sign-in works');
    // Revocations are kept only until the token would have expired anyway.
    await pool.query(
      `INSERT INTO probashi_shield.revoked_tokens (jti, user_id, expires_at)
       SELECT gen_random_uuid(), id, now() - interval '1 minute' FROM probashi_shield.users WHERE email = $1`, [email]);
    assert.equal(await as(third, 'POST', '/auth/logout'), 204);
    const { rows: [left] } = await pool.query(
      `SELECT count(*) FILTER (WHERE expires_at < now())::int AS expired, count(*)::int AS total
       FROM probashi_shield.revoked_tokens r JOIN probashi_shield.users u ON u.id = r.user_id WHERE u.email = $1`, [email]);
    assert.deepEqual(left, { expired: 0, total: 2 });
  });

  await t.test('agency accounts see only corroborated aggregate signals about their own agency', async () => {
    const { rows: [own] } = await pool.query(
      `INSERT INTO probashi_shield.agencies (name, license_no, status) VALUES ('Synthetic represented agency', $1, 'verified')
       RETURNING id`, [`${fixture}-represented`]);
    const representative = await user('agency-rep', 'agency');
    const unverified = await user('agency-unverified', 'agency');
    const elsewhere = await user('agency-other', 'agency');
    await pool.query(
      `INSERT INTO probashi_shield.agency_accounts (user_id, agency_id, verified, verified_at, verified_by, status)
       VALUES ($1, $2, true, now(), $5, 'approved'), ($3, $2, false, NULL, NULL, 'pending'), ($4, $6, true, now(), $5, 'approved')`,
      [representative.id, own.id, unverified.id, elsewhere.id, admin.id, agency.id]);
    await call(unverified, 'GET', '/risk', 401);

    const secret = 'Reporter Shirin Akter, phone 01700000000, paid the broker in cash.';
    const input = { agencyId: own.id, corridorId: corridor.id, visaCategory: 'work', pattern: 'passport_retention', narrative: secret };
    const { data: first } = await call(worker, 'POST', '/risk', 201, input);
    const { data: second } = await call(other, 'POST', '/risk', 201, input);
    const { data: dismissed } = await call(worker, 'POST', '/risk', 201, { ...input, pattern: 'fake_documents' });
    const { data: file } = await call(worker, 'POST', `/risk/${first.id}/evidence`, 201, attachment('%PDF-1.4 represented A'));
    await call(other, 'POST', `/risk/${second.id}/evidence`, 201, attachment('%PDF-1.4 represented B'));
    await call(admin, 'PATCH', `/risk/${dismissed.id}`, 200, { status: 'dismissed', reason: 'Synthetic dismissal for the agency scope test.' });

    const identity = { name: 'Synthetic represented agency', licenseNo: `${fixture}-represented`, registryStatus: 'verified' };
    assert.deepEqual((await call(representative, 'GET', '/risk', 200)).data, { agency: identity, signals: [] });
    await call(representative, 'GET', `/risk/${first.id}/evidence/${file.id}`, 403);
    await call(representative, 'DELETE', `/risk/${first.id}/evidence/${file.id}`, 403);
    await call(representative, 'POST', '/risk', 403, input);
    await call(representative, 'PATCH', `/risk/${first.id}`, 403, { status: 'dismissed', reason: 'Agency trying to dismiss a report.' });

    for (const id of [first.id, second.id]) {
      await call(admin, 'PATCH', `/risk/${id}`, 200, { status: 'corroborated', reason: 'Compared the two synthetic receipts.' });
    }
    const { data: published } = await call(representative, 'GET', '/risk', 200);
    assert.deepEqual(published.signals, [{ country: 'Malaysia', visaCategory: 'work', pattern: 'passport_retention', reportCount: 2 }]);
    const text = JSON.stringify(published);
    for (const leak of ['Shirin', '01700000000', 'broker', 'narrative', 'reporter', 'created_at', '"id"', 'attachments']) {
      assert.ok(!text.includes(leak), `agency response must not contain ${leak}`);
    }
    // An account for a different agency learns nothing about this one.
    assert.deepEqual((await call(elsewhere, 'GET', '/risk', 200)).data.signals, []);
    // Workers and administrators still see and handle evidence.
    const { data: mine } = await call(worker, 'GET', '/risk', 200);
    assert.deepEqual(mine.reports.find(report => report.id === first.id).attachments.map(String), [String(file.id)]);
    const { data: queue } = await call(admin, 'GET', '/risk', 200);
    assert.deepEqual(queue.reports.find(report => report.id === first.id).attachments.map(String), [String(file.id)]);
    await call(admin, 'GET', `/risk/${first.id}/evidence/${file.id}`, 200);
  });

  await t.test('agency representation is requested, reviewed by an administrator, audited and revocable', async () => {
    const { rows: [represented] } = await pool.query(
      `INSERT INTO probashi_shield.agencies (name, license_no, status) VALUES ('Synthetic onboarding agency', $1, 'verified')
       RETURNING id`, [`${fixture}-onboarding`]);
    const applicant = await user('agency-applicant', 'worker');
    const statement = 'I manage compliance for this agency and can show the licence.';
    // Accounts with worker records cannot represent an agency; neither can an unknown agency or a short statement.
    await call(worker, 'POST', '/agency-accounts/request', 409, { agencyId: represented.id, statement });
    await call(applicant, 'POST', '/agency-accounts/request', 400, { agencyId: represented.id, statement: 'short' });
    await call(applicant, 'POST', '/agency-accounts/request', 422, { agencyId: 999999999, statement });
    await call(applicant, 'POST', '/agency-accounts/request', 201, { agencyId: represented.id, statement });
    await call(applicant, 'POST', '/agency-accounts/request', 409, { agencyId: represented.id, statement });
    assert.equal((await call(applicant, 'GET', '/agency-accounts/me', 200)).data.account.status, 'pending');
    // A pending request grants nothing.
    await call({ ...applicant, role: 'agency' }, 'GET', '/risk', 401);
    await call(applicant, 'GET', '/agency-accounts', 403);
    await call(caseworker, 'POST', `/agency-accounts/${applicant.id}/approve`, 403, { method: 'in_person', notes: 'Caseworker attempt.' });

    // Administrators decide, with a recorded method, and never on their own account.
    await call(admin, 'POST', `/agency-accounts/${applicant.id}/approve`, 400, { method: 'trust_me', notes: 'Looks fine to me.' });
    await call(admin, 'POST', `/agency-accounts/${admin.id}/approve`, 403, { method: 'in_person', notes: 'Approving myself.' });
    const { data: queue } = await call(admin, 'GET', '/agency-accounts', 200);
    assert.equal(queue.accounts.find(row => row.user_id === applicant.id).statement, statement);
    await call(admin, 'POST', `/agency-accounts/${applicant.id}/approve`, 200,
      { method: 'licence_document', notes: 'Licence copy matches the directory; called the listed number.' });
    const representative = { ...applicant, role: 'agency' };
    // The applicant's worker session ends when the role changes, so it cannot create worker records afterwards.
    await call(applicant, 'GET', '/agency-accounts/me', 401);
    assert.equal((await pool.query('SELECT role FROM probashi_shield.users WHERE id = $1', [applicant.id])).rows[0].role, 'agency');
    assert.equal((await call(representative, 'GET', '/risk', 200)).data.agency.name, 'Synthetic onboarding agency');
    const { rows: decisions } = await pool.query(
      `SELECT action, actor_id, details FROM probashi_shield.audit_logs WHERE target_user_id = $1 AND entity_type = 'agency' ORDER BY id`,
      [applicant.id]);
    assert.deepEqual(decisions.map(row => row.action), ['AGENCY_REPRESENTATION_REQUESTED', 'AGENCY_REPRESENTATION_APPROVED']);
    assert.equal(decisions[1].actor_id, admin.id);
    assert.equal(decisions[1].details.method, 'licence_document');

    // Disputes and corrections: the agency's own messages and the administrator's reply, nothing more.
    await call(representative, 'POST', '/agency-accounts/requests', 400, { kind: 'complaint', message: 'Please remove the reports.' });
    const { data: filed } = await call(representative, 'POST', '/agency-accounts/requests', 201,
      { kind: 'correction', message: 'Our licence number in the directory has a typo.' });
    await call(worker, 'POST', '/agency-accounts/requests', 403, { kind: 'dispute', message: 'Worker trying to file.' });
    await call(representative, 'PATCH', `/agency-accounts/requests/${filed.id}`, 403, { response: 'Self-answer.' });
    await call(admin, 'PATCH', `/agency-accounts/requests/${filed.id}`, 200, { response: 'Checked and corrected.' });
    await call(admin, 'PATCH', `/agency-accounts/requests/${filed.id}`, 404, { response: 'Second answer.' });
    const { data: mine } = await call(representative, 'GET', '/agency-accounts/requests', 200);
    assert.deepEqual(mine.requests.map(row => [row.kind, row.status, row.response]), [['correction', 'answered', 'Checked and corrected.']]);
    // Another agency's representative sees none of it.
    const outsider = await pool.query("SELECT user_id FROM probashi_shield.agency_accounts WHERE status = 'approved' AND user_id <> $1 LIMIT 1", [applicant.id]);
    const { rows: [outsiderUser] } = await pool.query('SELECT id, email, role FROM probashi_shield.users WHERE id = $1', [outsider.rows[0].user_id]);
    assert.deepEqual((await call(outsiderUser, 'GET', '/agency-accounts/requests', 200)).data.requests, []);
    // Agencies never reach complaints or case data.
    await call(representative, 'GET', '/complaints', 403);

    // Revocation is immediate: the old agency token stops working and the account returns to a standard role.
    await call(admin, 'POST', `/agency-accounts/${applicant.id}/revoke`, 400, { reason: 'no' });
    await call(admin, 'POST', `/agency-accounts/${applicant.id}/revoke`, 200, { reason: 'Representative left the agency.' });
    await call(representative, 'GET', '/risk', 401);
    assert.equal((await call(applicant, 'GET', '/agency-accounts/me', 200)).data.account.status, 'revoked');
    await call(applicant, 'POST', '/agency-accounts/request', 201, { agencyId: represented.id, statement });
    await call(admin, 'POST', `/agency-accounts/${applicant.id}/reject`, 200, { reason: 'Could not reach the listed number.' });
    await call(admin, 'POST', `/agency-accounts/${applicant.id}/revoke`, 409, { reason: 'Revoking a second time.' });
    // The database itself keeps verified and status in step.
    await assert.rejects(pool.query("UPDATE probashi_shield.agency_accounts SET verified = true WHERE user_id = $1", [applicant.id]),
      { code: '23514' });
  });

  await t.test('audit-derived complaint, evidence, caseworker scopes and worker progress', async () => {
    const body = { subject: 'Recruitment fee request', description: 'Help me review this synthetic recruitment payment.' };
    await call(worker, 'POST', '/complaints', 400, { subject: 'x' });
    await call(worker, 'POST', '/documents/seed-demo-case', 201, {});
    const { data: audit } = await call(worker, 'POST', '/documents/audit', 201, {});
    await call(other, 'POST', '/complaints', 404, { ...body, auditId: audit.auditId });
    const { data: direct } = await call(other, 'POST', '/complaints', 201, body);
    const { data: created } = await call(worker, 'POST', '/complaints', 201, { ...body, auditId: audit.auditId });
    assert.notEqual(created.trackingId, direct.trackingId);
    const record = `/complaints/${created.trackingId}`;
    await call(other, 'GET', record, 404);
    await call(caseworker, 'GET', record, 404);
    await call(admin, 'PATCH', `${record}/assignment`, 422, { assignee: other.id });
    await call(admin, 'PATCH', `${record}/assignment`, 200, { assignee: caseworker.id });
    await call(anotherCaseworker, 'GET', record, 404);
    const { data: file } = await call(worker, 'POST', `${record}/evidence`, 201, attachment('%PDF-1.4 complaint'));
    await call(anotherCaseworker, 'GET', `${record}/evidence/${file.id}`, 404);
    await call(caseworker, 'GET', `${record}/evidence/${file.id}`, 200);
    // Viewing a case or its evidence takes no row lock: both return while another transaction holds the case.
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM probashi_shield.complaints WHERE tracking_id = $1 FOR UPDATE', [created.trackingId]);
      for (const [who, url] of [[worker, record], [caseworker, `${record}/evidence/${file.id}`]]) {
        let timer;
        const waited = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${url} waited on a row lock`)), 3000); });
        await Promise.race([call(who, 'GET', url, 200), waited]).finally(() => clearTimeout(timer));
      }
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
    await call(worker, 'PATCH', `${record}/status`, 403, { status: 'resolved' });
    const update = (status, expected = 200) => call(caseworker, 'PATCH', `${record}/status`, expected, { status, message: 'Synthetic caseworker progress message.' });
    await update('resolved', 409);
    await update('under_review');
    await update('action_required');
    await call(worker, 'POST', `${record}/response`, 201, { message: 'Here is my response to the caseworker.' });
    await update('resolved');
    await call(worker, 'POST', `${record}/evidence`, 409, attachment('%PDF-1.4 late upload'));
    await call(other, 'DELETE', `${record}/evidence/${file.id}`, 404);
    await call(worker, 'DELETE', `${record}/evidence/${file.id}`, 204);
    await call(caseworker, 'GET', `${record}/evidence/${file.id}`, 404);
    const { data: detail } = await call(worker, 'GET', record, 200);
    assert.equal(detail.complaint.status, 'resolved');
    assert.equal(detail.complaint.findings.feeVerdict, 'Red');
    assert.equal(detail.complaint.assigned_to, undefined);
    assert.equal(detail.timeline.find(event => event.action === 'CASE_ASSIGNED').details.toAssignee, undefined);
    assert.deepEqual(detail.timeline.map(event => event.action), ['CASE_SUBMITTED', 'CASE_ASSIGNED', 'CASE_EVIDENCE_ADDED',
      'CASE_STATUS_CHANGED', 'CASE_STATUS_CHANGED', 'CASE_WORKER_RESPONSE', 'CASE_STATUS_CHANGED', 'CASE_EVIDENCE_REMOVED']);
  });

  await t.test('legacy access stays closed and invitations are explicit, bound, minimized and revocable', async () => {
    const { data: before } = await call(nominee, 'GET', '/sharing', 200);
    assert.deepEqual(before.shared, []);
    await call(nominee, 'GET', `/journeys/${legacy.id}`, 403);
    const { data: created } = await call(worker, 'POST', '/journeys', 201, { agencyId: agency.id, corridorId: corridor.id });
    const id = created.journey.id;
    await call(worker, 'POST', `/sharing/${id}/invite`, 400, { email: nominee.email, consent: false });
    await call(other, 'POST', `/sharing/${id}/invite`, 404, { email: nominee.email, consent: true });
    const { data: invite } = await call(worker, 'POST', `/sharing/${id}/invite`, 201, { email: nominee.email, consent: true });
    await call(other, 'POST', '/sharing/accept', 404, { code: invite.code });
    const concurrent = await Promise.all([0, 1].map(() => call(nominee, 'POST', '/sharing/accept', [200, 404], { code: invite.code })));
    assert.deepEqual(concurrent.map(result => result.status).sort(), [200, 404]);
    await call(nominee, 'POST', '/sharing/accept', 404, { code: invite.code });
    await call(nominee, 'GET', `/documents/my?workerId=${worker.id}`, 403);
    await call(nominee, 'PATCH', `/journeys/${id}/steps/1`, 403, { status: 'passed' });
    await call(worker, 'PATCH', `/journeys/${id}/steps/1`, 200, { status: 'passed', notes: 'Private synthetic passport number' });
    const { data: after } = await call(nominee, 'GET', '/sharing', 200);
    assert.equal(after.shared.length, 1);
    assert.equal(after.shared[0].steps[0].status, 'passed');
    assert.deepEqual(Object.keys(after.shared[0].steps[0]).sort(), ['status', 'step_name', 'step_order']);
    assert.deepEqual(Object.keys(after.shared[0]).sort(), ['country', 'id', 'overall_status', 'steps', 'updated_since_consent']);
    await call(worker, 'DELETE', `/sharing/${id}/invite`, 204);
    assert.deepEqual((await call(nominee, 'GET', '/sharing', 200)).data.shared, []);
  });

  await t.test('simulated payment expiry invalidates only dependent approvals and recovery restores eligibility', async () => {
    const { data: created } = await call(worker, 'POST', '/journeys', 201, { agencyId: agency.id, corridorId: corridor.id });
    const id = created.journey.id;
    const payments = `/journeys/${id}/payments`;
    await call(worker, 'POST', payments, 400, { stepOrder: 2, amountBdt: '10.001' });
    const { data: first } = await call(worker, 'POST', payments, 201, { stepOrder: 1, amountBdt: 1000 });
    const { data: second } = await call(worker, 'POST', payments, 201, { stepOrder: 2, amountBdt: '2000.50' });
    assert.equal(second.milestone.status, 'waiting');
    await call(worker, 'POST', payments, 409, { stepOrder: 2, amountBdt: 2001 });
    const firstApproval = `${payments}/${first.milestone.id}/approve`;
    const secondApproval = `${payments}/${second.milestone.id}/approve`;
    await call(worker, 'POST', secondApproval, 409);
    await call(other, 'GET', payments, 403);
    await call(nominee, 'GET', payments, 403);
    await call(admin, 'POST', secondApproval, 403);
    const pass = step => call(worker, 'PATCH', `/journeys/${id}/steps/${step}`, 200, { status: 'passed' });
    await pass(1);
    await pass(2);
    await call(worker, 'POST', firstApproval, 200);
    await Promise.all([0, 1].map(() => call(worker, 'POST', secondApproval, 200)));
    await pool.query(`UPDATE probashi_shield.journey_steps SET expires_at = now() - interval '1 minute'
      WHERE journey_id = $1 AND step_order = 2`, [id]);
    const sweep = require('../routes/journeys').sweepExpiredJourneys;
    const result = await sweep();
    assert.ok(result.swept.includes(String(id)));
    await call(worker, 'POST', secondApproval, 409);
    const { data: blocked } = await call(worker, 'GET', payments, 200);
    assert.deepEqual(blocked.milestones.map(row => row.status), ['approved', 'blocked']);
    assert.deepEqual(blocked.milestones[1].requirements, [{ stepOrder: 2, status: 'expired' }]);
    assert.equal(blocked.history.filter(entry => entry.action === 'MILESTONE_APPROVED').length, 2);
    await pass(2);
    const { data: recovered } = await call(worker, 'GET', payments, 200);
    assert.deepEqual(recovered.milestones.map(row => row.status), ['approved', 'eligible']);
    await call(worker, 'POST', secondApproval, 200);

    // A lapse found while an administrator reads the journey is recorded as the system's, not the reader's.
    await pool.query(`UPDATE probashi_shield.journey_steps SET expires_at = now() - interval '1 minute'
      WHERE journey_id = $1 AND step_order = 2`, [id]);
    assert.equal((await call(admin, 'GET', `/journeys/${id}`, 200)).data.journey.overall_status, 'blocked_recovery');
    const { rows: rollbacks } = await pool.query(
      `SELECT actor_id, details->>'trigger' AS trigger FROM probashi_shield.audit_logs
       WHERE entity_type = 'journey' AND entity_id = $1 AND action = 'STEP_EXPIRED_ROLLBACK' ORDER BY id`, [id]);
    assert.deepEqual(rollbacks.map(row => row.actor_id), [null, null]);
  });

  await t.test('target dates stay separate from clearance validity; overdue stages alert once without rollback', async () => {
    const { data: created } = await call(worker, 'POST', '/journeys', 201, { agencyId: agency.id, corridorId: corridor.id });
    const id = created.journey.id;
    const step = order => `/journeys/${id}/steps/${order}`;
    await call(worker, 'PATCH', step(1), 200, { status: 'passed' });
    const { data: passed } = await call(worker, 'PATCH', step(2), 200, { status: 'passed' });
    const rule = passed.steps[1].expires_at;
    assert.equal(new Date(rule) - new Date(passed.steps[1].completed_at), 90 * 24 * 60 * 60 * 1000);
    // The audit's bypasses, over HTTP.
    await call(worker, 'PATCH', step(2), 403, { expiresAt: '2099-12-31' });
    await call(worker, 'PATCH', step(3), 409, { expiresAt: '2099-12-31' });
    await call(worker, 'PATCH', step(4), 400, { expiresAt: '2099-12-31' });
    await call(worker, 'PATCH', step(2), 403, { expiresAt: '2099-12-31', overrideReason: 'Please keep my clearance open.' });
    const stored = async order => (await pool.query(
      'SELECT expires_at, due_at, validity_override_reason FROM probashi_shield.journey_steps WHERE journey_id = $1 AND step_order = $2',
      [id, order])).rows[0];
    assert.equal((await stored(2)).expires_at.toISOString(), rule);

    // Share with a nominee so the overdue reminder reaches them too.
    const { data: invite } = await call(worker, 'POST', `/sharing/${id}/invite`, 201, { email: nominee.email, consent: true });
    await call(nominee, 'POST', '/sharing/accept', 200, { code: invite.code });
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const { data: late } = await call(worker, 'PATCH', step(3), 200, { dueAt: yesterday });
    assert.equal(late.steps[2].overdue, true);
    assert.equal(late.steps[2].status, 'pending');
    assert.equal(late.steps[2].expires_at, null);
    assert.equal(late.journey.payment_frozen, false);
    assert.deepEqual(late.recoveryPlan.overdueSteps.map(row => row.stepOrder), [3]);
    const count = async action => (await pool.query(
      'SELECT count(*)::int AS n FROM probashi_shield.audit_logs WHERE entity_type = $1 AND entity_id = $2 AND action = $3',
      ['journey', id, action])).rows[0].n;
    assert.equal(await count('STEP_OVERDUE'), 1);
    await call(worker, 'GET', `/journeys/${id}`, 200);
    const sweep = require('../routes/journeys').sweepExpiredJourneys;
    assert.ok(!(await sweep()).swept.includes(String(id)));
    assert.equal(await count('STEP_OVERDUE'), 1);
    const { data: nomineeAlert } = await pool.query(
      `SELECT details FROM probashi_shield.audit_logs WHERE entity_id = $1 AND action = 'NOMINEE_ALERT_DISPATCHED'
       AND target_user_id = $2 ORDER BY id DESC LIMIT 1`, [id, nominee.id]).then(result => ({ data: result.rows[0] }));
    assert.equal(nomineeAlert.details.reason, 'overdue');
    assert.deepEqual(nomineeAlert.details.overdueSteps, [3]);
    // A new missed date is a new reminder.
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    await call(worker, 'PATCH', step(3), 200, { dueAt: twoDaysAgo });
    assert.equal(await count('STEP_OVERDUE'), 2);
    const { data: detail } = await call(worker, 'GET', `/journeys/${id}`, 200);
    assert.equal(detail.alerts.filter(alert => alert.action === 'STEP_OVERDUE').length, 2);

    // The sweep raises a reminder for a journey nobody opens.
    await pool.query(`UPDATE probashi_shield.journey_steps SET due_at = now() - interval '1 hour'
      WHERE journey_id = $1 AND step_order = 4`, [id]);
    assert.ok((await sweep()).swept.includes(String(id)));
    assert.equal(await count('STEP_OVERDUE'), 3);
    assert.ok(!(await sweep()).swept.includes(String(id)));

    // Administrators may extend validity only with a reason, and the override is audited.
    const extended = new Date(Date.now() + 120 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    await call(admin, 'PATCH', step(2), 400, { expiresAt: extended });
    await call(admin, 'PATCH', step(2), 200, { expiresAt: extended, overrideReason: 'Embassy accepts a four-month certificate.' });
    assert.equal((await stored(2)).validity_override_reason, 'Embassy accepts a four-month certificate.');
    const { rows: [override] } = await pool.query(
      `SELECT actor_id, details FROM probashi_shield.audit_logs WHERE entity_id = $1 AND action = 'CLEARANCE_VALIDITY_OVERRIDDEN'`, [id]);
    assert.equal(override.actor_id, admin.id);
    assert.equal(override.details.from, rule);
    assert.equal(override.details.ruleDays, 90);

    // A validity stored past the rule before this fix is clamped by the sweep and rolls the journey back.
    await pool.query(`UPDATE probashi_shield.journey_steps SET completed_at = now() - interval '100 days',
      expires_at = '2099-12-31', validity_override_reason = NULL WHERE journey_id = $1 AND step_order = 2`, [id]);
    assert.ok((await sweep()).swept.includes(String(id)));
    const { data: rolledBack } = await call(worker, 'GET', `/journeys/${id}`, 200);
    assert.equal(rolledBack.steps[1].status, 'expired');
    assert.equal(rolledBack.journey.payment_frozen, true);
    assert.equal(await count('STEP_EXPIRED_ROLLBACK'), 1);
  });

  await t.test('agency verification comes only from the registry, and flagged or revoked agencies cannot start a journey', async () => {
    const registered = async status => (await pool.query(
      `INSERT INTO probashi_shield.agencies (name, license_no, status) VALUES ($1, $2, $3) RETURNING id`,
      [`Synthetic ${status} agency`, `${fixture}-${status}`, status])).rows[0].id;
    const [flagged, revoked, checked] = [await registered('flagged'), await registered('revoked'), await registered('verified')];
    for (const agencyId of [flagged, revoked]) {
      const { data } = await call(worker, 'POST', '/journeys', 422, { agencyId, corridorId: corridor.id });
      assert.equal(data.code, 'agencyNotVerified');
    }
    const { data: created } = await call(worker, 'POST', '/journeys', 201, { agencyId: checked, corridorId: corridor.id });
    const id = created.journey.id;
    assert.equal(created.steps[0].status, 'passed');
    const registryLog = async () => (await pool.query(
      `SELECT details FROM probashi_shield.audit_logs WHERE entity_id = $1 AND action = 'AGENCY_REGISTRY_CHECKED' ORDER BY id`,
      [id])).rows.map(row => row.details);
    const [initial] = await registryLog();
    assert.equal(initial.source, 'demo_directory');
    assert.equal(initial.official, false);
    assert.equal(initial.passed, true);

    // A worker may record a failure, but never self-attest a pass; neither may an administrator.
    await call(worker, 'PATCH', `/journeys/${id}/steps/1`, 200, { status: 'failed' });
    await call(worker, 'PATCH', `/journeys/${id}/steps/1`, 409, { status: 'passed' });
    await call(admin, 'PATCH', `/journeys/${id}/steps/1`, 409, { status: 'passed' });
    await call(other, 'POST', `/journeys/${id}/agency-check`, 403);

    await pool.query("UPDATE probashi_shield.agencies SET status = 'flagged' WHERE id = $1", [checked]);
    const { data: refused } = await call(worker, 'POST', `/journeys/${id}/agency-check`, 409);
    assert.equal(refused.steps[0].status, 'failed');
    assert.equal(refused.registry.status, 'flagged');
    assert.equal(refused.registry.official, false);

    await pool.query("UPDATE probashi_shield.agencies SET status = 'verified' WHERE id = $1", [checked]);
    const { data: passed } = await call(worker, 'POST', `/journeys/${id}/agency-check`, 200);
    assert.equal(passed.steps[0].status, 'passed');
    assert.equal(passed.steps[0].retry_count, 1);
    assert.deepEqual((await registryLog()).map(entry => entry.passed), [true, false, true]);
  });

  await t.test('assigned caseworkers of open complaints get one inbox notification per journey transition', async () => {
    const owner = await user('inbox-worker', 'worker');
    const complaint = async () => (await call(owner, 'POST', '/complaints', 201,
      { subject: 'Synthetic inbox case', description: 'A synthetic complaint for the caseworker inbox test.' })).data.trackingId;
    const [open, elsewhere, closed, unassigned] = [await complaint(), await complaint(), await complaint(), await complaint()];
    const assign = (tracking, assignee) => call(admin, 'PATCH', `/complaints/${tracking}/assignment`, 200, { assignee });
    await assign(open, caseworker.id);
    await assign(elsewhere, anotherCaseworker.id);
    await assign(closed, caseworker.id);
    for (const status of ['under_review', 'resolved']) {
      await call(caseworker, 'PATCH', `/complaints/${closed}/status`, 200, { status, message: 'Synthetic resolution message.' });
    }
    const inbox = async (who = caseworker) => (await call(who, 'GET', '/complaints/notifications', 200)).data;
    assert.deepEqual(await inbox(), { notifications: [], unread: 0 });

    const { data: created } = await call(owner, 'POST', '/journeys', 201, { agencyId: agency.id, corridorId: corridor.id });
    const id = created.journey.id;
    for (const order of [1, 2, 3]) await call(owner, 'PATCH', `/journeys/${id}/steps/${order}`, 200, { status: 'passed' });
    await pool.query(`UPDATE probashi_shield.journey_steps SET expires_at = now() - interval '1 minute'
      WHERE journey_id = $1 AND step_order = 2`, [id]);
    const sweep = require('../routes/journeys').sweepExpiredJourneys;
    assert.ok((await sweep()).swept.includes(String(id)));
    await sweep();
    await call(owner, 'GET', `/journeys/${id}`, 200);

    const first = await inbox();
    assert.equal(first.unread, 1);
    assert.equal(first.notifications.length, 1);
    const [rollback] = first.notifications;
    assert.equal(rollback.tracking_id, open);
    assert.equal(rollback.kind, 'journey_rollback');
    assert.deepEqual(rollback.details, { overallStatus: 'blocked_recovery', paymentFrozen: true, expiredSteps: ['medical'], reopenedCount: 1 });
    assert.equal(rollback.read_at, null);
    assert.equal((await inbox(anotherCaseworker)).notifications.length, 1);
    // The caseworker still cannot open the journey.
    await call(caseworker, 'GET', `/journeys/${id}`, 403);

    await call(owner, 'PATCH', `/journeys/${id}/steps/2`, 200, { status: 'passed' });
    const second = await inbox();
    assert.deepEqual(second.notifications.map(row => row.kind), ['journey_recovered', 'journey_rollback']);
    assert.equal(second.unread, 2);

    // Read state, and nobody else can change it.
    await call(anotherCaseworker, 'PATCH', `/complaints/notifications/${rollback.id}`, 404, { read: true });
    await call(caseworker, 'PATCH', `/complaints/notifications/${rollback.id}`, 400, { read: 'yes' });
    const { data: marked } = await call(caseworker, 'PATCH', `/complaints/notifications/${rollback.id}`, 200, { read: true });
    assert.ok(marked.notification.read_at);
    assert.equal((await inbox()).unread, 1);
    await call(caseworker, 'PATCH', `/complaints/notifications/${rollback.id}`, 200, { read: false });
    assert.equal((await call(caseworker, 'POST', '/complaints/notifications/read-all', 200)).data.marked, 2);
    assert.equal((await inbox()).unread, 0);
    for (const who of [owner, admin]) await call(who, 'GET', '/complaints/notifications', 403);

    // The case timeline records each delivery; closed and unassigned cases get nothing.
    const timelineOf = async (tracking, who) => (await call(who, 'GET', `/complaints/${tracking}`, 200)).data.timeline
      .filter(event => event.action === 'CASE_JOURNEY_ROLLBACK_ALERT');
    assert.equal((await timelineOf(open, caseworker)).length, 2);
    assert.equal((await timelineOf(closed, caseworker)).length, 0);
    assert.equal((await timelineOf(unassigned, owner)).length, 0);
    // A repeat delivery of the same transition is refused by the database itself.
    const { rows: [row] } = await pool.query(
      'SELECT caseworker_id, complaint_id, journey_event_id, kind, details FROM probashi_shield.caseworker_notifications WHERE id = $1',
      [rollback.id]);
    await assert.rejects(pool.query(
      `INSERT INTO probashi_shield.caseworker_notifications (caseworker_id, complaint_id, journey_event_id, kind, details)
       VALUES ($1, $2, $3, $4, $5)`, Object.values(row)), { code: '23505' });
    // Reassigning the case removes it from the former caseworker's inbox.
    await assign(open, anotherCaseworker.id);
    assert.deepEqual((await inbox()).notifications, []);
  });

  await t.test('a licence suspension rolls back active journeys, freezes payments and alerts everyone; restoring recovers', async () => {
    const { rows: [licensed] } = await pool.query(
      `INSERT INTO probashi_shield.agencies (name, license_no, status) VALUES ($1, $2, 'verified') RETURNING id`,
      ['Synthetic threat agency', `${fixture}-threat`]);
    const owner = await user('threat-worker', 'worker');
    const departed = await user('threat-departed', 'worker');
    const kin = await user('threat-kin', 'nominee');
    const { data: created } = await call(owner, 'POST', '/journeys', 201, { agencyId: licensed.id, corridorId: corridor.id });
    const id = created.journey.id;
    for (const order of [2, 3]) await call(owner, 'PATCH', `/journeys/${id}/steps/${order}`, 200, { status: 'passed' });
    await pool.query(
      `INSERT INTO probashi_shield.journey_consents (journey_id, invite_email, expires_at, nominee_id, accepted_at)
       VALUES ($1, $2, now() + interval '1 day', $3, now())`, [id, kin.email, kin.id]);
    const { data: { milestone } } = await call(owner, 'POST', `/journeys/${id}/payments`, 201, { stepOrder: 3, amountBdt: '5000' });
    await call(owner, 'POST', `/journeys/${id}/payments/${milestone.id}/approve`, 200);
    const { data: { trackingId } } = await call(owner, 'POST', '/complaints', 201,
      { subject: 'Synthetic licence case', description: 'A synthetic complaint for the licence threat test.' });
    await call(admin, 'PATCH', `/complaints/${trackingId}/assignment`, 200, { assignee: caseworker.id });
    // A worker who has already flown is out of reach of a later licence change.
    const { data: flown } = await call(departed, 'POST', '/journeys', 201, { agencyId: licensed.id, corridorId: corridor.id });
    await pool.query(`UPDATE probashi_shield.journey_steps SET status = 'passed', completed_at = now() WHERE journey_id = $1`, [flown.journey.id]);
    await pool.query("UPDATE probashi_shield.journeys SET overall_status = 'completed', flight_ready = true WHERE id = $1", [flown.journey.id]);

    const route = `/admin/agencies/${licensed.id}/status`;
    const reason = 'Synthetic registry notice: licence suspended pending inquiry.';
    await call(owner, 'PATCH', route, 403, { status: 'suspended', reason });
    await call(caseworker, 'PATCH', route, 403, { status: 'suspended', reason });
    await call(admin, 'PATCH', route, 400, { status: 'closed', reason });
    await call(admin, 'PATCH', route, 400, { status: 'suspended', reason: 'short' });
    await call(admin, 'PATCH', route, 400, { status: 'suspended', reason, source: 'registry_sync' });
    await call(admin, 'PATCH', '/admin/agencies/999999999/status', 404, { status: 'suspended', reason });
    const listed = async () => (await call(admin, 'GET', '/admin/agencies', 200)).data.agencies
      .find(row => String(row.id) === String(licensed.id));
    assert.equal((await listed()).active_journeys, 1);

    const { data: suspended } = await call(admin, 'PATCH', route, 200, { status: 'suspended', reason });
    assert.equal(suspended.event.from, 'verified');
    assert.equal(suspended.event.to, 'suspended');
    assert.equal(suspended.event.journeysAffected, 1);
    assert.deepEqual(suspended.journeys, [{ journeyId: String(id), response: 'rolled_back', overallStatus: 'blocked_recovery', paymentFrozen: true }]);
    await call(admin, 'PATCH', route, 409, { status: 'suspended', reason });
    assert.equal((await listed()).last_change.to, 'suspended');

    const { data: state } = await call(owner, 'GET', `/journeys/${id}`, 200);
    assert.deepEqual(state.steps.slice(0, 3).map(step => step.status), ['failed', 'reopened', 'reopened']);
    assert.equal(state.journey.payment_frozen, true);
    assert.equal(state.journey.agency_status, 'suspended');
    const alert = state.alerts.find(row => row.action === 'AGENCY_LICENCE_ALERT');
    assert.equal(alert.details.reason, reason);
    assert.equal(alert.details.source, 'administrator');
    assert.equal(alert.details.response, 'rolled_back');
    const { data: payments } = await call(owner, 'GET', `/journeys/${id}/payments`, 200);
    assert.equal(payments.milestones[0].status, 'blocked');
    const nomineeAlerts = async () => (await pool.query(
      `SELECT details->>'reason' AS reason FROM probashi_shield.audit_logs
       WHERE action = 'NOMINEE_ALERT_DISPATCHED' AND entity_id = $1 AND target_user_id = $2 ORDER BY id`, [id, kin.id])).rows.map(row => row.reason);
    assert.deepEqual(await nomineeAlerts(), ['agency_licence']);
    const inbox = (await call(caseworker, 'GET', '/complaints/notifications', 200)).data.notifications
      .filter(row => row.tracking_id === trackingId);
    assert.deepEqual(inbox.map(row => row.kind), ['agency_licence_change']);
    assert.equal(inbox[0].details.to, 'suspended');
    // The departed worker's journey is untouched, and nobody can start a new journey with this agency.
    const { rows: [untouched] } = await pool.query('SELECT overall_status, payment_frozen FROM probashi_shield.journeys WHERE id = $1', [flown.journey.id]);
    assert.deepEqual(untouched, { overall_status: 'completed', payment_frozen: false });
    assert.equal((await call(other, 'POST', '/journeys', 422, { agencyId: licensed.id, corridorId: corridor.id })).data.code, 'agencyNotVerified');

    const { data: restored } = await call(admin, 'PATCH', route, 200, { status: 'verified', reason: 'Synthetic registry notice: suspension lifted.' });
    assert.equal(restored.journeys[0].response, 'restored');
    assert.equal(restored.journeys[0].paymentFrozen, false);
    const { data: after } = await call(owner, 'GET', `/journeys/${id}`, 200);
    assert.equal(after.steps[0].status, 'passed');
    assert.equal(after.journey.payment_frozen, false);
    assert.deepEqual(await nomineeAlerts(), ['agency_licence', 'agency_restored']);
    const { rows: events } = await pool.query(
      'SELECT from_status, to_status, source, journeys_affected FROM probashi_shield.agency_status_events WHERE agency_id = $1 ORDER BY id', [licensed.id]);
    assert.deepEqual(events, [
      { from_status: 'verified', to_status: 'suspended', source: 'administrator', journeys_affected: 1 },
      { from_status: 'suspended', to_status: 'verified', source: 'administrator', journeys_affected: 1 },
    ]);

    // The decision trace explains both responses, newest first, to the worker (and administrators) only: a nominee
    // keeps the minimized view of journey sharing.
    await call(other, 'GET', `/journeys/${id}/trace`, 403);
    await call(kin, 'GET', `/journeys/${id}/trace`, 403);
    const { data: { decisions } } = await call(owner, 'GET', `/journeys/${id}/trace`, 200);
    const [restoredDecision, suspendedDecision] = decisions;
    assert.equal(restoredDecision.kind, 'agency_licence');
    assert.equal(restoredDecision.actor, 'administrator');
    assert.equal(restoredDecision.steps.find(entry => entry.stage === 'decide').code, 'stage1Restored');
    assert.deepEqual(suspendedDecision.steps.map(entry => entry.stage).slice(0, 4), ['detect', 'verify', 'rule', 'decide']);
    assert.deepEqual(suspendedDecision.steps[0].params,
      { agency: 'Synthetic threat agency', from: 'verified', to: 'suspended', source: 'administrator', reason });
    assert.equal(suspendedDecision.steps[1].params.status, 'suspended');
    assert.equal(suspendedDecision.steps[1].params.passed, false);
    const acts = suspendedDecision.steps.filter(entry => entry.stage === 'act').map(entry => entry.code);
    for (const code of ['stagesReopened', 'paymentsFrozen', 'nomineeAlerted', 'milestonesChanged', 'caseworkersAlerted']) {
      assert.ok(acts.includes(code), `${code} in ${acts}`);
    }
    assert.equal(decisions.at(-1).kind, 'created');
  });

  await t.test('a licence change between stored RAIMS snapshots runs the threat response end to end', async () => {
    const { inTransaction } = require('../db/transaction');
    const { applySnapshot, recordFailure, fetchAllowed } = require('../services/registrySync');
    // Shaped like the public page; invented agencies, phones and addresses.
    const page = rows => `<table id="agentTable"><thead><tr><th>#SL</th><th>License No</th><th>Agent Name</th><th>Address</th>
      <th>Office Phone</th><th>License Status</th><th>License validity date</th></tr></thead><tbody>${rows.map(([no, name, status, valid]) =>
      `<tr><td></td><td>${no}</td><td>${name}</td><td>1 Synthetic Road</td><td>01700000000</td><td>${status}</td><td>${valid}</td></tr>`).join('')}</tbody></table>`;
    // Registry tables are global; start clean, and use licence numbers no earlier run has used.
    for (const table of ['registry_licence_changes', 'registry_licences', 'registry_snapshots']) await pool.query(`DELETE FROM probashi_shield.${table}`);
    const base = 100000 + Math.floor(Math.random() * 800000);
    const [rlA, rlB, rlC] = [base, base + 1, base + 2].map(n => `RL${n}`);
    const fillers = Array.from({ length: 8 }, (_, i) => [`RL${base + 10 + i}`, `Synthetic Filler ${i}`, 'Active', '01/Jan/2030']);
    const sync = (rows, now = new Date()) => inTransaction(client => applySnapshot(client, { html: page([...rows, ...fillers]), sourceUrl: 'file:synthetic' }, { now }));

    const { rows: [official] } = await pool.query(
      `INSERT INTO probashi_shield.agencies (name, license_no, status) VALUES ('Synthetic Registry Overseas Ltd', $1, 'verified') RETURNING id`, [`rl-${base}`]);
    const { rows: [flagged] } = await pool.query(
      `INSERT INTO probashi_shield.agencies (name, license_no, status) VALUES ('Synthetic Flagged Manpower', $1, 'flagged') RETURNING id`, [rlB]);
    const { rows: [impostor] } = await pool.query(
      `INSERT INTO probashi_shield.agencies (name, license_no, status) VALUES ('Completely Different Travels', $1, 'verified') RETURNING id`, [rlC]);
    const traveller = await user('registry-worker', 'worker');

    // Before the first sync there is nothing official to answer with.
    assert.equal((await call(null, 'GET', `/directory/licences/${rlA}`, 503)).data.code, 'registryNotSynced');
    const first = await sync([
      [rlA, 'SYNTHETIC REGISTRY OVERSEAS LIMITED', 'Active', '01/Jan/2030'],
      [rlB, 'Synthetic Flagged Manpower', 'Active', '01/Jan/2030'],
      [rlC, 'Real Licensed Agency', 'Active', '01/Jan/2030'],
    ]);
    assert.equal(first.changes, 0);
    assert.deepEqual(first.agencyResponses, []);
    const { data: { licence } } = await call(null, 'GET', `/directory/licences/rl ${base}`, 200);
    assert.equal(licence.registryStatus, 'Active');
    assert.equal(licence.official, true);
    assert.equal(licence.source, 'BMET RAIMS public registry');
    assert.equal(licence.verified, true);
    assert.ok(!('directoryStatus' in licence));
    assert.equal((await call(null, 'GET', '/directory/licences/RL7777', 404)).data.code, 'licenceNotListed');
    await call(null, 'GET', '/directory/licences/DEMO-RL-001', 400);

    const { data: started } = await call(traveller, 'POST', '/journeys', 201, { agencyId: official.id, corridorId: corridor.id });
    const id = started.journey.id;
    const check = (await pool.query(
      `SELECT details FROM probashi_shield.audit_logs WHERE action = 'AGENCY_REGISTRY_CHECKED' AND entity_id = $1 ORDER BY id DESC LIMIT 1`, [id])).rows[0].details;
    assert.equal(check.official, true);
    assert.equal(check.source, 'BMET RAIMS public registry');

    // The registry suspends the licence: the journey rolls back and payments freeze, with the registry as source.
    const suspended = await sync([
      [rlA, 'SYNTHETIC REGISTRY OVERSEAS LIMITED', 'Suspended', '01/Jan/2030'],
      [rlB, 'Synthetic Flagged Manpower', 'Active', '01/Jan/2030'],
      [rlC, 'Real Licensed Agency', 'Cancelled', '01/Jan/2030'],
    ]);
    assert.equal(suspended.changes, 2);
    // Only the agency whose name matches the licence follows the registry; the impostor is not linked to it.
    assert.deepEqual(suspended.agencyResponses, [{ agencyId: String(official.id), from: 'verified', to: 'suspended', journeysAffected: 1 }]);
    const { data: frozen } = await call(traveller, 'GET', `/journeys/${id}`, 200);
    assert.equal(frozen.journey.payment_frozen, true);
    assert.equal(frozen.steps[0].status, 'failed');
    const alert = frozen.alerts.find(row => row.action === 'AGENCY_LICENCE_ALERT');
    assert.equal(alert.details.source, 'registry_sync');
    assert.match(alert.details.reason, new RegExp(`BMET RAIMS public registry lists licence ${rlA} as Suspended`));
    const { rows: changeRows } = await pool.query(
      `SELECT licence_no, change, from_status, to_status FROM probashi_shield.registry_licence_changes
       WHERE snapshot_id = $1 ORDER BY licence_no`, [suspended.snapshotId]);
    assert.deepEqual(changeRows, [
      { licence_no: rlA, change: 'changed', from_status: 'Active', to_status: 'Suspended' },
      { licence_no: rlC, change: 'changed', from_status: 'Active', to_status: 'Cancelled' },
    ]);
    const { rows: [unlinked] } = await pool.query('SELECT status FROM probashi_shield.agencies WHERE id = $1', [impostor.id]);
    assert.equal(unlinked.status, 'verified');

    // A broken page (far fewer rows) and a failed fetch keep the last good data.
    await assert.rejects(inTransaction(client => applySnapshot(client, { html: page([fillers[0]]) })), /broken page/);
    await recordFailure(pool, { error: new Error('synthetic timeout') });
    assert.equal(await fetchAllowed(pool), false);
    assert.equal((await call(null, 'GET', `/directory/licences/${rlA}`, 200)).data.licence.registryStatus, 'Suspended');

    // Restored in the registry: the registry lifts its own suspension; the administrator's flag stays.
    const restored = await sync([
      [rlA, 'SYNTHETIC REGISTRY OVERSEAS LIMITED', 'Active', '01/Jan/2030'],
      [rlB, 'Synthetic Flagged Manpower', 'Active', '01/Jan/2030'],
      [rlC, 'Real Licensed Agency', 'Cancelled', '01/Jan/2030'],
    ]);
    assert.deepEqual(restored.agencyResponses, [{ agencyId: String(official.id), from: 'suspended', to: 'verified', journeysAffected: 1 }]);
    assert.equal((await call(traveller, 'GET', `/journeys/${id}`, 200)).data.journey.payment_frozen, false);
    const { rows: [stillFlagged] } = await pool.query('SELECT status FROM probashi_shield.agencies WHERE id = $1', [flagged.id]);
    assert.equal(stillFlagged.status, 'flagged');

    // An Active licence whose validity date has passed is expired: blocked, and the threat response runs again.
    const expired = await sync([
      [rlA, 'SYNTHETIC REGISTRY OVERSEAS LIMITED', 'Active', '01/Jan/2020'],
      [rlB, 'Synthetic Flagged Manpower', 'Active', '01/Jan/2030'],
      [rlC, 'Real Licensed Agency', 'Cancelled', '01/Jan/2030'],
    ]);
    assert.deepEqual(expired.agencyResponses, [{ agencyId: String(official.id), from: 'verified', to: 'suspended', journeysAffected: 1 }]);
    assert.equal((await call(other, 'POST', '/journeys', 422, { agencyId: official.id, corridorId: corridor.id })).data.code, 'agencyNotVerified');
  });

  await t.test('the scam check answers from the rules and the registry, and stores nothing but the outcome', async () => {
    const message = 'Malaysia factory job, 100% visa guarantee. Khoroch 3 lakh, advance 50k bkash e 01712345678. Licence RL-0000.';
    await call(worker, 'POST', '/scam/check', 400, { text: 'short' });
    await call(worker, 'POST', '/scam/check', 400, { text: message, useAi: 'yes' });
    await call(worker, 'POST', '/scam/check', 400, { text: message, store: true });
    const { data } = await call(worker, 'POST', '/scam/check', 200, { text: message, useAi: true });
    assert.equal(data.level, 'high');
    assert.equal(data.stored, false);
    assert.equal(data.ai.status, 'unavailable');
    assert.ok(data.indicators.some(item => item.code === 'licenceNotFound'));
    assert.ok(data.indicators.some(item => item.code === 'feeAboveCap'));
    assert.ok(!data.maskedText.includes('01712345678'));
    const { rows } = await pool.query(
      "SELECT details FROM probashi_shield.audit_logs WHERE action = 'SCAM_CHECK_RUN' AND actor_id = $1 ORDER BY id DESC LIMIT 1", [worker.id]);
    assert.equal(rows[0].details.level, 'high');
    const logged = JSON.stringify(rows[0].details);
    // Indicator codes are logged; no words of the message are.
    for (const fragment of ['bkash', '01712345678', 'Khoroch', 'RL-0000', 'factory']) assert.ok(!logged.includes(fragment), fragment);

    // Without signing in: the same answer, no audit entry, only the day's total.
    const totals = async () => {
      const { rows: [row] } = await pool.query(
        `SELECT (SELECT count(*)::int FROM probashi_shield.audit_logs) AS logs,
                (SELECT COALESCE(sum(checks), 0)::int FROM probashi_shield.public_check_counts WHERE kind = 'scam' AND outcome = 'high') AS checks`);
      return row;
    };
    const before = await totals();
    const { data: open } = await call(null, 'POST', '/scam/check', 200, { text: message });
    assert.equal(open.level, 'high');
    assert.equal((await call(null, 'POST', '/scam/check', 401, { text: message, useAi: true })).data.code, 'aiNeedsSignIn');
    assert.deepEqual(await totals(), { logs: before.logs, checks: before.checks + 1 });
  });
});
