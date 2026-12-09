const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { test } = require('node:test');
const jwt = require('jsonwebtoken');

const connection = process.env.SAFETY_TEST_DATABASE_URL;

test('safety workflows over HTTP and PostgreSQL', { skip: !connection }, async t => {
  const url = new URL(connection);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    && url.pathname === '/probashi_shield_test', 'Use a disposable local database named probashi_shield_test.');
  process.env.DATABASE_URL = connection;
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

  async function sqlFile(name) {
    return readFile(path.join(__dirname, '../db', name), 'utf8');
  }
  await pool.query(await sqlFile('schema.sql'));
  await pool.query(await sqlFile('safety.sql'));
  await pool.query(await sqlFile('seed.sql'));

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
  await pool.query(await sqlFile('safety.sql'));

  async function call(actor, method, url, expected, body) {
    const headers = {};
    if (actor) headers.authorization = `Bearer ${jwt.sign(actor, process.env.JWT_SECRET, { issuer: 'probashi-shield', expiresIn: '5m' })}`;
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
  });
});
