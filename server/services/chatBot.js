// What the chat bots (Telegram, WhatsApp) answer: the same checks as the website, in Bangla. Each channel file
// only turns its own messages into { key, text } or { key, image } and sends the answer back. A message's text or
// picture is never stored or logged.
const { checkMessage, maxLength, minLength } = require('./scamDetector');
const { readScreenshotText } = require('./forensicsEngine');
const { lookupLicence } = require('./agencyRegistry');
const { canonicalLicenceNo, SOURCE_NAME } = require('./raimsRegistry');
const text = require('./whatsappText.json');

const SITE = 'https://shottikina.vercel.app/scam-check';
const PENDING_MS = 10 * 60_000;

// Platforms send a message again if our answer is slow. shortcut: remembered in this process only; with more
// than one server instance, keep the ids in the database.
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
const expired = 'অনুমতির সময় পেরিয়ে গেছে। ছবিটা আবার পাঠান।';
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
  // The model's line names its score, as the website shows it; other evidence quotes the message and is left out.
  const reasons = result.indicators.filter(item => text[`scam.code.${item.code}`])
    .map(item => `${text[`scam.code.${item.code}`]}${item.code === 'learnedModel' && item.evidence ? `: ${item.evidence}` : ''}`);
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

async function readImage(load, deps) {
  try {
    const { buffer, mimeType } = await load();
    if (buffer.length > 5 * 1024 * 1024) return unreadable;
    const words = await (deps.readScreenshot ?? readScreenshotText)(buffer, mimeType);
    return words ? checkText(words, deps.db) : unreadable;
  } catch (error) {
    if (['INVALID_SCREENSHOT', 'MANUAL_INPUT_REQUIRED'].includes(error.code)) return unreadable;
    throw error;
  }
}

// The answer to one message from one sender (`key`, unique across channels). `image.load` downloads the
// picture; it runs only after the sender says yes.
async function answer({ key, text: body, image }, deps, now = Date.now()) {
  if (image) {
    pending.set(key, { load: image.load, until: now + PENDING_MS });
    return askConsent;
  }
  if (typeof body !== 'string') return help;
  const waiting = pending.get(key);
  pending.delete(key);
  if (waiting && yes.test(body)) return waiting.until > now ? readImage(waiting.load, deps) : expired;
  return checkText(body, deps.db);
}

module.exports = { answer, firstTime, formatReply, help, askConsent, unreadable };
