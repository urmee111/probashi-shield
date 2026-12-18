// The Telegram side of the chat bot (answers come from chatBot.js). Needs only TELEGRAM_BOT_TOKEN (Render →
// Environment); the server registers its own webhook at start-up, with a secret derived from the token that
// Telegram sends back on every call. Private chats only. The token is never logged.
const crypto = require('node:crypto');
const { answer, firstTime, help } = require('./chatBot');

const API = 'https://api.telegram.org';
const imageTypes = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

function config(env = process.env) {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return null;
  return { token, secret: crypto.createHash('sha256').update(`${token}:webhook`).digest('hex') };
}

function secretValid(header, cfg) {
  if (typeof header !== 'string') return false;
  const given = Buffer.from(header);
  const expected = Buffer.from(cfg.secret);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

async function call(method, params, cfg, fetchImpl) {
  const response = await fetchImpl(`${API}/bot${cfg.token}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params), signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok) throw Object.assign(new Error('Telegram API request failed'), { code: `TELEGRAM_HTTP_${response.status}` });
  return data.result;
}

async function downloadImage(fileId, cfg, fetchImpl) {
  const { file_path: filePath } = await call('getFile', { file_id: fileId }, cfg, fetchImpl);
  const mimeType = imageTypes[String(filePath).split('.').pop().toLowerCase()];
  if (!mimeType) throw Object.assign(new Error('Not an image'), { code: 'INVALID_SCREENSHOT' });
  const response = await fetchImpl(`${API}/file/bot${cfg.token}/${filePath}`, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw Object.assign(new Error('Telegram download failed'), { code: `TELEGRAM_HTTP_${response.status}` });
  return { buffer: Buffer.from(await response.arrayBuffer()), mimeType };
}

// The picture in a message: the largest photo size, or an image sent as a file.
function imageOf(message) {
  if (Array.isArray(message.photo) && message.photo.length) return message.photo.at(-1).file_id;
  if (/^image\/(?:jpeg|png|webp)$/.test(message.document?.mime_type ?? '')) return message.document.file_id;
  return null;
}

// Handles one webhook update. Errors are logged by code only, never with the content.
async function handleUpdate(update, deps) {
  const message = update?.message;
  if (!message || message.chat?.type !== 'private' || !Number.isInteger(update.update_id)) return;
  if (!firstTime(`tg:${update.update_id}`)) return;
  const fileId = imageOf(message);
  try {
    const reply = typeof message.text === 'string' && message.text.startsWith('/')
      ? help
      : await answer({
        key: `tg:${message.chat.id}`,
        text: message.text,
        image: fileId ? { load: () => downloadImage(fileId, deps.cfg, deps.fetchImpl) } : null,
      }, deps);
    await call('sendMessage', { chat_id: message.chat.id, text: reply, link_preview_options: { is_disabled: true } }, deps.cfg, deps.fetchImpl);
  } catch (error) {
    console.error('Telegram message failed', error.code || error.name);
  }
}

// Points Telegram at this server. Runs at start-up when the token and the public address are known.
async function registerWebhook(baseUrl, cfg = config(), fetchImpl = fetch) {
  if (!cfg || !baseUrl) return false;
  await call('setWebhook', {
    url: `${baseUrl.replace(/\/$/, '')}/api/telegram/webhook`, secret_token: cfg.secret, allowed_updates: ['message'],
  }, cfg, fetchImpl);
  return true;
}

module.exports = { config, secretValid, handleUpdate, registerWebhook };
