// The WhatsApp bot: the same checks as the website, answered in Bangla. A message's text or picture is never
// stored or logged; only error codes are. Needs WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET and
// WHATSAPP_VERIFY_TOKEN (Render → Environment); without all four the webhook answers 404.
const crypto = require('node:crypto');
const { checkMessage, maxLength, minLength } = require('./scamDetector');
const { readScreenshotText } = require('./forensicsEngine');
const { lookupLicence } = require('./agencyRegistry');
const { canonicalLicenceNo, SOURCE_NAME } = require('./raimsRegistry');
const text = require('./whatsappText.json');

const GRAPH = 'https://graph.facebook.com/v26.0';
const SITE = 'https://shottikina.vercel.app/check';
const PENDING_MS = 10 * 60_000;

function config(env = process.env) {
  const names = ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN'];
  const values = names.map(name => env[name]?.trim());
  if (values.some(value => !value)) return null;
  const [token, phoneNumberId, appSecret, verifyToken] = values;
  return { token, phoneNumberId, appSecret, verifyToken };
}

// X-Hub-Signature-256 is an HMAC of the exact bytes Meta sent, with the app secret.
function signatureValid(rawBody, header, appSecret) {
  if (!Buffer.isBuffer(rawBody) || typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const expected = Buffer.from(crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex'));
  const given = Buffer.from(header.slice(7));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

function incomingMessages(payload) {
  return (payload?.entry ?? []).flatMap(entry => (entry?.changes ?? []).flatMap(change => change?.value?.messages ?? []))
    .filter(message => typeof message?.id === 'string' && typeof message?.from === 'string');
}

// Meta sends a message again if our answer is slow. shortcut: remembered in this process only; with more than
// one server instance, keep the ids in the database.
const handled = new Map();
function firstTime(id, now = Date.now()) {
  if (handled.has(id)) return false;
  handled.set(id, now);
  if (handled.size > 5000) handled.delete(handled.keys().next().value);
  return true;
}

// A picture waiting for "yes" before it goes to Gemini, by sender.
const pending = new Map();

const help = [
  'সত্যি কিনা · ShottiKina',
  'বিদেশে চাকরির কোনো মেসেজ বা বিজ্ঞাপন এখানে পাঠান, আমরা প্রতারণার লক্ষণ খুঁজে বাংলায় জানাব। RL নম্বর থাকলে সরকারি তালিকায় লাইসেন্সও দেখব।',
  'বিজ্ঞাপনের ছবি (screenshot) পাঠালে পড়ার আগে আপনার অনুমতি চাইব।',
  `ওয়েবসাইট: ${SITE}`,
].join('\n\n');
const askConsent = 'ছবির ভেতরের ফোন নম্বর বা নাম আমরা লুকাতে পারি না। ছবিটা পড়তে Google Gemini-তে পাঠাতে "হ্যাঁ" লিখুন (১০ মিনিটের মধ্যে)। না চাইলে মেসেজের লেখাটা কপি করে পাঠান।';
const unreadable = 'ছবিটা এখন পড়া গেল না। মেসেজের লেখাটা কপি করে পাঠান।';
const yes = /^\s*(?:হ্যাঁ|হ্যা|হাঁ|ha+n?|haa|yes|y|ok)\s*[.!]?\s*$/i;

function licenceLine(no, found) {
  if (!found.licence) return `❌ ${no}: সরকারি তালিকায় এই নম্বর নেই।`;
  const { licence } = found;
  if (licence.verified) {
    const until = licence.validUntil ? `, মেয়াদ ${licence.validUntil} পর্যন্ত` : '';
    return `✅ ${no} (${licence.registryName}): সরকারি তালিকায় সক্রিয়${until}।${licence.expiryWarning ? ' মেয়াদ শিগগির শেষ হবে।' : ''}`;
  }
  if (licence.expired) return `⚠️ ${no} (${licence.registryName}): লাইসেন্সের মেয়াদ ${licence.validUntil}-এ শেষ হয়েছে।`;
  return `⚠️ ${no} (${licence.registryName}): সরকারি তালিকায় অবস্থা "${licence.registryStatus}", সক্রিয় নয়।`;
}

// The Bangla answer for one check, with the official licence lines when the message gives RL numbers.
function formatReply(result, licenceLines = [], checkedAt = null) {
  const reasons = result.indicators.map(item => text[`scam.code.${item.code}`]).filter(Boolean);
  return [
    `${result.level === 'high' ? '🔴' : result.level === 'medium' ? '🟡' : '🟢'} ${text[`scam.level.${result.level}`]}`,
    reasons.length ? `কারণ:\n${[...new Set(reasons)].map(reason => `• ${reason}`).join('\n')}` : null,
    text[`scam.levelHint.${result.level}`],
    licenceLines.length ? `${licenceLines.join('\n')}\nসূত্র: ${SOURCE_NAME}${checkedAt ? `, ${checkedAt.slice(0, 10)}` : ''}` : null,
    `এটা একটা সহায়ক যাচাই, সরকারি সিদ্ধান্ত নয়। বিস্তারিত: ${SITE}`,
  ].filter(Boolean).join('\n\n');
}

async function loadReference(db) {
  const [{ rows: agencies }, { rows: corridors }] = await Promise.all([
    db.query('SELECT id, name, license_no, status FROM probashi_shield.agencies ORDER BY id'),
    db.query(`SELECT id, country, max_legal_fee_bdt, min_expected_salary_bdt, max_expected_salary_bdt
              FROM probashi_shield.corridors ORDER BY id`),
  ]);
  return { agencies, corridors };
}

async function checkText(body, db) {
  const cut = Array.from(body.trim()).slice(0, maxLength).join('');
  if (Array.from(cut).length < minLength) return help;
  const result = await checkMessage(cut, await loadReference(db));
  const numbers = [...new Set([...cut.matchAll(/\bRL[\s-]?\d{1,5}\b/gi)].map(match => canonicalLicenceNo(match[0])).filter(Boolean))].slice(0, 3);
  const lines = [];
  let checkedAt = null;
  for (const no of numbers) {
    const found = await lookupLicence(db, no);
    if (!found.synced) break;
    checkedAt = found.checkedAt;
    lines.push(licenceLine(no, found));
  }
  return formatReply(result, lines, checkedAt);
}

async function graph(path, cfg, fetchImpl, init = {}) {
  const response = await fetchImpl(path.startsWith('http') ? path : `${GRAPH}/${path}`, {
    ...init, headers: { Authorization: `Bearer ${cfg.token}`, ...init.headers }, signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw Object.assign(new Error('WhatsApp API request failed'), { code: `WHATSAPP_HTTP_${response.status}` });
  return response;
}

async function downloadImage(mediaId, cfg, fetchImpl) {
  const { url, mime_type: mimeType } = await (await graph(encodeURIComponent(mediaId), cfg, fetchImpl)).json();
  if (typeof url !== 'string' || !url.startsWith('https://')) throw Object.assign(new Error('No media URL'), { code: 'WHATSAPP_NO_MEDIA_URL' });
  const buffer = Buffer.from(await (await graph(url, cfg, fetchImpl)).arrayBuffer());
  return { buffer, mimeType: String(mimeType || '').split(';')[0].trim() };
}

async function readImage(mediaId, deps) {
  try {
    const { buffer, mimeType } = await downloadImage(mediaId, deps.cfg, deps.fetchImpl);
    if (buffer.length > 5 * 1024 * 1024) return unreadable;
    const words = await (deps.readScreenshot ?? readScreenshotText)(buffer, mimeType);
    return words ? checkText(words, deps.db) : unreadable;
  } catch (error) {
    if (['INVALID_SCREENSHOT', 'MANUAL_INPUT_REQUIRED'].includes(error.code)) return unreadable;
    throw error;
  }
}

// The answer to one incoming message, or null for a message type we ignore (reactions, status updates).
async function answer(message, deps, now = Date.now()) {
  if (message.type === 'image' && typeof message.image?.id === 'string') {
    pending.set(message.from, { mediaId: message.image.id, until: now + PENDING_MS });
    return askConsent;
  }
  if (message.type === 'text' && typeof message.text?.body === 'string') {
    const waiting = pending.get(message.from);
    if (waiting && yes.test(message.text.body)) {
      pending.delete(message.from);
      return waiting.until > now ? readImage(waiting.mediaId, deps) : 'অনুমতির সময় পেরিয়ে গেছে। ছবিটা আবার পাঠান।';
    }
    pending.delete(message.from);
    return checkText(message.text.body, deps.db);
  }
  return message.type === 'reaction' ? null : help;
}

async function sendText(to, body, cfg, fetchImpl) {
  await graph(`${encodeURIComponent(cfg.phoneNumberId)}/messages`, cfg, fetchImpl, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body, preview_url: false } }),
  });
}

// Handles every new message of one webhook delivery. Errors are logged by code only, never with the content.
async function handleDelivery(payload, deps) {
  for (const message of incomingMessages(payload)) {
    if (!firstTime(message.id)) continue;
    try {
      const reply = await answer(message, deps);
      if (reply) await sendText(message.from, reply, deps.cfg, deps.fetchImpl);
    } catch (error) {
      console.error('WhatsApp message failed', error.code || error.name);
    }
  }
}

module.exports = { config, signatureValid, incomingMessages, firstTime, formatReply, answer, handleDelivery, help, askConsent };
