// Reads the BMET RAIMS public agency registry (https://raims.oep.gov.bd/agencies), a public HTML page with
// no API. Keeps only licence number, agency name, licence status and validity date: never phone or address.
const crypto = require('node:crypto');

const SOURCE_URL = 'https://raims.oep.gov.bd/agencies';
const SOURCE_NAME = 'BMET RAIMS public registry';
const USER_AGENT = 'ProbashiShield-RegistrySync/0.1 (+https://probashi-shield.onrender.com)';
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function decodeText(html) {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') // &amp; last, so "&amp;lt;" stays "&lt;"
    .replace(/\s+/g, ' ').trim();
}

// "RL0001", "rl-1" and "RL 0001" are one licence. Returns null for anything that is not an RL number,
// so demo licences such as "DEMO-RL-001" never match the official registry.
function canonicalLicenceNo(value) {
  const m = /^RL(\d{1,6})$/.exec(String(value ?? '').toUpperCase().replace(/[\s-]+/g, ''));
  return m ? `RL${m[1].replace(/^0+(?=\d)/, '').padStart(4, '0')}` : null;
}

// "01/Mar/2027" → "2027-03-01"; anything else → null (counted as a parse problem by the caller).
function parseValidity(text) {
  const m = /^(\d{1,2})\/([A-Za-z]{3})\/(\d{4})$/.exec(text);
  const month = m && MONTHS[m[2].toLowerCase()];
  if (!month) return null;
  const iso = `${m[3]}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null; // rejects 31/Feb rollover
}

// Columns: #SL, License No, Agent Name, Address, Office Phone, License Status, License validity date.
function parseRegistryHtml(html) {
  const table = /<table[^>]*id="agentTable"[^>]*>([\s\S]*?)<\/table>/i.exec(html);
  if (!table) throw new Error('RAIMS agency table not found; the page layout may have changed');
  const header = [...table[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((h) => decodeText(h[1]).toLowerCase());
  const col = (label) => header.findIndex((h) => h.includes(label));
  const idx = { licence: col('license no'), name: col('agent name'), status: col('license status'), validity: col('validity') };
  if (Object.values(idx).some((i) => i < 0)) throw new Error(`RAIMS table header changed: ${header.join(' | ')}`);

  const agencies = [];
  const errors = [];
  const seen = new Set();
  const body = /<tbody[^>]*>([\s\S]*?)<\/tbody>/i.exec(table[1]);
  for (const row of (body ? body[1] : '').matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => decodeText(c[1]));
    const licenceNo = canonicalLicenceNo(cells[idx.licence]);
    const name = cells[idx.name] || '';
    const status = cells[idx.status] || '';
    const validityText = cells[idx.validity] || '';
    const validUntil = parseValidity(validityText);
    if (!licenceNo || !name || !status) {
      errors.push({ licenceNo: cells[idx.licence] || null, problem: 'missing licence number, name or status' });
      continue;
    }
    if (seen.has(licenceNo)) {
      errors.push({ licenceNo, problem: 'listed more than once; the first row is kept' });
      continue;
    }
    seen.add(licenceNo);
    if (validityText && !validUntil) errors.push({ licenceNo, problem: `unreadable validity date "${validityText}"` });
    agencies.push({ licenceNo, name, status, validUntil });
  }
  if (agencies.length === 0) throw new Error('RAIMS table had no readable agency rows');
  return { agencies, errors };
}

// Only "Active" counts as verified; "Server Locked", "Suspended", "Expired" and anything new do not.
const isVerifiedStatus = (status) => status.trim().toLowerCase() === 'active';

function countByStatus(agencies) {
  const counts = {};
  for (const a of agencies) counts[a.status] = (counts[a.status] || 0) + 1;
  return counts;
}

// previous: Map of licence number to the stored { status, valid_until }; agencies: the newly parsed rows.
function diffLicences(previous, agencies) {
  const changes = [];
  const current = new Set();
  for (const a of agencies) {
    current.add(a.licenceNo);
    const before = previous.get(a.licenceNo);
    if (!before) changes.push({ licenceNo: a.licenceNo, change: 'added', toStatus: a.status, toValidUntil: a.validUntil });
    else if (before.status !== a.status || before.valid_until !== a.validUntil) {
      changes.push({ licenceNo: a.licenceNo, change: 'changed', fromStatus: before.status, toStatus: a.status,
        fromValidUntil: before.valid_until, toValidUntil: a.validUntil });
    }
  }
  for (const [licenceNo, before] of previous) {
    if (!current.has(licenceNo) && before.status !== 'Not listed') {
      changes.push({ licenceNo, change: 'removed', fromStatus: before.status, toStatus: 'Not listed',
        fromValidUntil: before.valid_until, toValidUntil: before.valid_until });
    }
  }
  return changes;
}

async function fetchRegistry({ fetchImpl = fetch, timeoutMs = 60000 } = {}) {
  const response = await fetchImpl(SOURCE_URL, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`RAIMS answered HTTP ${response.status}`);
  const html = await response.text();
  return {
    html,
    sourceUrl: SOURCE_URL,
    fetchedAt: new Date().toISOString(),
    contentSha256: crypto.createHash('sha256').update(html).digest('hex'),
  };
}

module.exports = { SOURCE_URL, SOURCE_NAME, USER_AGENT, canonicalLicenceNo, parseRegistryHtml, parseValidity, isVerifiedStatus, countByStatus, diffLicences, fetchRegistry };
