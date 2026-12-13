const assert = require('node:assert/strict');
const { test } = require('node:test');
const { parseRegistryHtml, parseValidity, isVerifiedStatus, countByStatus, fetchRegistry } = require('../services/raimsRegistry');

// Shaped like the live page (Dec 13, 2026); names, phones and addresses here are invented.
const page = `<html><table style="x"><tr><td>layout</td></tr></table>
<table class="table" id="agentTable"><thead><tr><th>#SL</th><th>License No</th><th>Agent Name</th>
<th style="max-width: 350px;">Address</th><th>Office Phone</th><th>License Status</th><th>License validity date</th></tr></thead>
<tbody>
<tr><td></td><td>RL0001</td><td> Alpha  Overseas	</td><td>1 Road, Dhaka</td><td>+8801700000000</td><td>Active</td><td>01/Mar/2027</td></tr>
<tr><td></td><td>rl 0002</td><td>Beta &amp; Sons</td><td>2 Road</td><td>01700000001</td><td>Server Locked</td><td>19/May/2025</td></tr>
<tr><td></td><td>RL0003</td><td>Gamma Ltd</td><td>3 Road</td><td>01700000002</td><td>Suspended</td><td>31/Feb/2026</td></tr>
<tr><td></td><td></td><td>No Licence</td><td>4 Road</td><td>01700000003</td><td>Active</td><td>01/Jan/2027</td></tr>
</tbody></table></html>`;

test('parses only licence number, name, status and validity from the agency table', () => {
  const { agencies, errors } = parseRegistryHtml(page);
  assert.deepEqual(agencies[0], { licenceNo: 'RL0001', name: 'Alpha Overseas', status: 'Active', validUntil: '2027-03-01' });
  assert.deepEqual(agencies[1], { licenceNo: 'RL0002', name: 'Beta & Sons', status: 'Server Locked', validUntil: '2025-05-19' });
  assert.equal(agencies.length, 3);
  assert.ok(!JSON.stringify(agencies).includes('0170'), 'phone numbers are never kept');
  assert.ok(!JSON.stringify(agencies).includes('Road'), 'addresses are never kept');
  assert.equal(errors.length, 2); // the row without a licence number, and the impossible 31 February
  assert.equal(agencies[2].validUntil, null);
  assert.deepEqual(countByStatus(agencies), { Active: 1, 'Server Locked': 1, Suspended: 1 });
});

test('only Active counts as verified', () => {
  assert.equal(isVerifiedStatus('Active'), true);
  for (const status of ['Server Locked', 'Suspended', 'Expired', 'Cancelled', 'Inactive', 'Active (pending)']) {
    assert.equal(isVerifiedStatus(status), false, status);
  }
});

test('validity dates parse strictly', () => {
  assert.equal(parseValidity('07/Feb/2029'), '2029-02-07');
  assert.equal(parseValidity('2029-02-07'), null);
  assert.equal(parseValidity('07/Foo/2029'), null);
});

test('a changed page layout fails loudly instead of returning an empty registry', () => {
  assert.throws(() => parseRegistryHtml('<html>maintenance</html>'), /table not found/);
  assert.throws(() => parseRegistryHtml(page.replace('License Status', 'State')), /header changed/);
  assert.throws(() => parseRegistryHtml(page.replace(/<tbody>[\s\S]*<\/tbody>/, '<tbody></tbody>')), /no readable agency rows/);
});

test('fetch sends the identifying User-Agent and hashes the content', async () => {
  let seen;
  const fetchImpl = async (url, options) => { seen = { url, options }; return { ok: true, text: async () => page }; };
  const snapshot = await fetchRegistry({ fetchImpl });
  assert.equal(seen.url, 'https://raims.oep.gov.bd/agencies');
  assert.match(seen.options.headers['User-Agent'], /ProbashiShield/);
  assert.match(snapshot.contentSha256, /^[0-9a-f]{64}$/);
  await assert.rejects(fetchRegistry({ fetchImpl: async () => ({ ok: false, status: 503 }) }), /HTTP 503/);
});

const { canonicalLicenceNo } = require('../services/raimsRegistry');
const { assessLicence } = require('../services/agencyRegistry');
const { diffLicences } = require('../services/registrySync');

test('licence numbers are compared in one canonical form; demo licences never match', () => {
  assert.equal(canonicalLicenceNo('RL0001'), 'RL0001');
  assert.equal(canonicalLicenceNo('rl-1'), 'RL0001');
  assert.equal(canonicalLicenceNo(' RL 2058 '), 'RL2058');
  assert.equal(canonicalLicenceNo('RL12345'), 'RL12345');
  assert.equal(canonicalLicenceNo('DEMO-RL-001'), null);
  assert.equal(canonicalLicenceNo('RL'), null);
  assert.equal(canonicalLicenceNo(null), null);
});

test('licence assessment: warn in the last 30 days, block after the validity date, only Active passes', () => {
  const now = new Date('2026-12-13T12:00:00Z');
  const active = valid => assessLicence({ status: 'Active', valid_until: valid }, now);
  assert.deepEqual([active('2027-06-01').verified, active('2027-06-01').expiryWarning], [true, false]);
  assert.deepEqual([active('2027-01-05').verified, active('2027-01-05').expiryWarning, active('2027-01-05').expiresInDays], [true, true, 23]);
  assert.equal(active('2026-12-13').verified, true, 'valid through the last day');
  assert.deepEqual([active('2026-12-12').verified, active('2026-12-12').expired, active('2026-12-12').directoryStatus], [false, true, 'suspended']);
  assert.equal(active(null).verified, true);
  assert.equal(assessLicence({ status: 'Cancelled', valid_until: '2030-01-01' }, now).directoryStatus, 'revoked');
  for (const status of ['Suspended', 'Server Locked', 'Expired', 'Not listed']) {
    assert.equal(assessLicence({ status, valid_until: '2030-01-01' }, now).directoryStatus, 'suspended', status);
  }
});

test('snapshot diff finds added, changed and removed licences', () => {
  const previous = new Map([
    ['RL0001', { status: 'Active', valid_until: '2027-01-01' }],
    ['RL0002', { status: 'Active', valid_until: '2027-01-01' }],
    ['RL0003', { status: 'Active', valid_until: '2027-01-01' }],
  ]);
  const changes = diffLicences(previous, [
    { licenceNo: 'RL0001', status: 'Active', validUntil: '2027-01-01' },
    { licenceNo: 'RL0002', status: 'Suspended', validUntil: '2027-01-01' },
    { licenceNo: 'RL0004', status: 'Active', validUntil: '2028-01-01' },
  ]);
  assert.deepEqual(changes.map(c => [c.licenceNo, c.change, c.toStatus]), [
    ['RL0002', 'changed', 'Suspended'], ['RL0004', 'added', 'Active'], ['RL0003', 'removed', 'Not listed'],
  ]);
});
