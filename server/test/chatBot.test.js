// The route module loads the database pool, which needs a URL; nothing here connects to it.
process.env.DATABASE_URL ||= 'postgres://test:test@127.0.0.1:9/probashi_test';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const express = require('express');
const bot = require('../services/whatsappBot');
const chat = require('../services/chatBot');
const telegram = require('../services/telegramBot');
const { readScreenshotText } = require('../services/forensicsEngine');
const labels = require('../services/whatsappText.json');

const secret = 'test-app-secret';
const sign = body => `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
const env = { WHATSAPP_TOKEN: 'token', WHATSAPP_PHONE_NUMBER_ID: '123', WHATSAPP_APP_SECRET: secret, WHATSAPP_VERIFY_TOKEN: 'verify' };

// A database that answers only the queries the bot makes: no directory agencies, one official licence.
const db = {
  async query(sql) {
    if (sql.includes('registry_snapshots')) return { rows: [{ fetched_at: '2026-12-18T00:00:00Z' }] };
    if (sql.includes('registry_licences')) return { rows: [{ licence_no: 'RL1234', name: 'Test Overseas', status: 'Active', valid_until: '2099-01-01' }] };
    return { rows: [] };
  },
};
const message = (id, from, extra) => ({ entry: [{ changes: [{ value: { messages: [{ id, from, ...extra }] } }] }] });

test('the webhook signature is an HMAC of the exact body with the app secret', () => {
  const body = Buffer.from('{"entry":[]}');
  assert.equal(bot.signatureValid(body, sign(body), secret), true);
  assert.equal(bot.signatureValid(Buffer.from('{"entry": []}'), sign(body), secret), false);
  assert.equal(bot.signatureValid(body, undefined, secret), false);
  assert.equal(bot.signatureValid(body, 'sha256=abc', secret), false);
  assert.equal(bot.config({ ...env, WHATSAPP_APP_SECRET: ' ' }), null);
});

test('the bot uses the same Bangla labels as the website', async () => {
  const { default: bn } = await import(pathToFileURL(path.join(__dirname, '../../client/src/i18n/bn.js')).href);
  for (const [key, value] of Object.entries(labels)) assert.equal(value, bn[key], key);
  for (const key of Object.keys(bn).filter(key => /^scam\.(?:code|level|levelHint)\./.test(key))) assert.ok(labels[key], `${key} is missing in whatsappText.json`);
});

test('a text gets the level, the reasons and the official licence status in Bangla', async () => {
  const reply = await chat.answer({ key: 't:1', text: 'Malaysia job 100% visa guarantee, advance 50000 taka bKash koren. RL 1234' }, { db });
  assert.match(reply, new RegExp(labels['scam.level.high']));
  assert.match(reply, new RegExp(labels['scam.code.guarantee']));
  assert.match(reply, /✅ RL1234 \(Test Overseas\)/);
  assert.match(reply, /BMET RAIMS/);
  assert.match(reply, /shottikina\.vercel\.app\/scam-check/);
  assert.match(reply, /\d+\/100/, 'the model line gives its score');
  assert.equal(await chat.answer({ key: 't:1', text: 'hi' }, { db }), chat.help);
  assert.equal(await chat.answer({ key: 't:1' }, { db }), chat.help);
});

test('WhatsApp: a picture goes to Gemini only after the sender says yes, and every message is answered once', async () => {
  const sent = [];
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(16)]);
  const fetchImpl = async (url, init) => {
    if (url.endsWith('/messages')) { sent.push(JSON.parse(init.body)); return new Response('{}'); }
    if (url.includes('/media-1')) return Response.json({ url: 'https://lookaside.example/media', mime_type: 'image/png' });
    return new Response(png);
  };
  let read = 0;
  const deps = { db, cfg: bot.config(env), fetchImpl, readScreenshot: async () => { read += 1; return 'Ghore boshe protidin 3000 taka income, WhatsApp korun'; } };
  await bot.handleDelivery(message('wamid.1', '8802', { type: 'image', image: { id: 'media-1' } }), deps);
  assert.equal(sent.at(-1).text.body, chat.askConsent);
  assert.equal(read, 0);
  await bot.handleDelivery(message('wamid.2', '8802', { type: 'text', text: { body: 'হ্যাঁ' } }), deps);
  assert.equal(read, 1);
  assert.equal(sent.at(-1).to, '8802');
  assert.match(sent.at(-1).text.body, new RegExp(labels['scam.code.easyMoney']));
  await bot.handleDelivery(message('wamid.2', '8802', { type: 'text', text: { body: 'হ্যাঁ' } }), deps);
  assert.equal(sent.length, 2, 'a resent message is not answered again');
});

test('Telegram: a picture is read only after yes, a resent update is skipped, groups are ignored', async () => {
  const cfg = telegram.config({ TELEGRAM_BOT_TOKEN: '123:abc' });
  const sent = [];
  const fetchImpl = async (url, init) => {
    if (url.endsWith('/sendMessage')) { sent.push(JSON.parse(init.body)); return Response.json({ ok: true, result: {} }); }
    if (url.endsWith('/getFile')) return Response.json({ ok: true, result: { file_path: 'photos/file_1.jpg' } });
    return new Response(Buffer.from('ffd8ff00', 'hex'));
  };
  let read = 0;
  const deps = { db, cfg, fetchImpl, readScreenshot: async (buffer, mimeType) => { read += 1; assert.equal(mimeType, 'image/jpeg'); return 'Visa 100% guarantee, advance 50000 taka bKash'; } };
  const update = (id, message) => ({ update_id: id, message: { chat: { id: 77, type: 'private' }, ...message } });
  await telegram.handleUpdate(update(1, { text: '/start' }), deps);
  assert.equal(sent.at(-1).text, chat.help);
  await telegram.handleUpdate(update(2, { photo: [{ file_id: 'small' }, { file_id: 'big' }] }), deps);
  assert.equal(sent.at(-1).text, chat.askConsent);
  await telegram.handleUpdate(update(3, { text: 'yes' }), deps);
  assert.equal(read, 1);
  assert.match(sent.at(-1).text, new RegExp(labels['scam.level.high']));
  await telegram.handleUpdate(update(3, { text: 'yes' }), deps);
  await telegram.handleUpdate({ update_id: 4, message: { chat: { id: 9, type: 'group' }, text: 'Visa 100% guarantee' } }, deps);
  assert.equal(sent.length, 3);
  assert.ok(telegram.secretValid(cfg.secret, cfg));
  assert.ok(!telegram.secretValid('wrong', cfg));
  assert.match(cfg.secret, /^[a-f0-9]{64}$/);
});

test('the webhook answers Meta\'s check, refuses a bad signature and is off without its settings', async () => {
  const saved = { ...process.env };
  const router = require('../routes/whatsapp');
  const app = express().use('/api/whatsapp', router);
  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/whatsapp/webhook`;
  try {
    for (const name of Object.keys(env)) delete process.env[name];
    assert.equal((await fetch(`${base}?hub.mode=subscribe&hub.verify_token=verify&hub.challenge=42`)).status, 404);
    Object.assign(process.env, env);
    const ok = await fetch(`${base}?hub.mode=subscribe&hub.verify_token=verify&hub.challenge=42`);
    assert.equal(await ok.text(), '42');
    assert.equal((await fetch(`${base}?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42`)).status, 403);
    const body = '{"entry":[]}';
    assert.equal((await fetch(base, { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=00' } })).status, 401);
    assert.equal((await fetch(base, { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sign(body) } })).status, 200);
  } finally {
    server.close();
    for (const name of Object.keys(env)) delete process.env[name];
    Object.assign(process.env, saved);
  }
});

test('a screenshot is read as plain text, and anything but an image is refused', async () => {
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(16)]);
  const text = await readScreenshotText(png, 'image/png', { generate: async () => ({ text: '{"text":" Visa 100% \\u0007guarantee "}', model: 'm' }) });
  assert.equal(text, 'Visa 100% guarantee');
  await assert.rejects(readScreenshotText(Buffer.from('%PDF-1.4'), 'application/pdf'), { code: 'INVALID_SCREENSHOT' });
  await assert.rejects(readScreenshotText(png, 'image/png', { generate: async () => { throw Object.assign(new Error('x'), { code: 'GEMINI_UNAVAILABLE', reason: 'r' }); } }), { code: 'MANUAL_INPUT_REQUIRED' });
});

test('the Telegram webhook needs its secret, is off without a token, and registers itself with that secret', async () => {
  const saved = process.env.TELEGRAM_BOT_TOKEN;
  const app = express().use('/api/telegram', require('../routes/telegram'));
  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/telegram/webhook`;
  const post = secret => fetch(base, { method: 'POST', body: '{"update_id":1}', headers: { 'Content-Type': 'application/json', ...(secret && { 'X-Telegram-Bot-Api-Secret-Token': secret }) } });
  try {
    delete process.env.TELEGRAM_BOT_TOKEN;
    assert.equal((await post('x')).status, 404);
    process.env.TELEGRAM_BOT_TOKEN = '123:abc';
    assert.equal((await post()).status, 401);
    assert.equal((await post('wrong')).status, 401);
    assert.equal((await post(telegram.config().secret)).status, 200);
  } finally {
    server.close();
    if (saved === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = saved;
  }
  const calls = [];
  const cfg = telegram.config({ TELEGRAM_BOT_TOKEN: '123:abc' });
  assert.equal(await telegram.registerWebhook('https://api.example/', cfg, async (url, init) => { calls.push([url, JSON.parse(init.body)]); return Response.json({ ok: true, result: true }); }), true);
  assert.equal(calls[0][0], 'https://api.telegram.org/bot123:abc/setWebhook');
  assert.deepEqual(calls[0][1], { url: 'https://api.example/api/telegram/webhook', secret_token: cfg.secret, allowed_updates: ['message'] });
  assert.equal(await telegram.registerWebhook(undefined, cfg), false);
});
