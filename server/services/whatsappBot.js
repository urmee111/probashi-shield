// The WhatsApp side of the chat bot (answers come from chatBot.js). Needs WHATSAPP_TOKEN,
// WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET and WHATSAPP_VERIFY_TOKEN (Render → Environment) and a
// business-verified Meta account; without all four the webhook answers 404.
const crypto = require('node:crypto');
const { answer, firstTime } = require('./chatBot');

const GRAPH = 'https://graph.facebook.com/v26.0';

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

async function sendText(to, body, cfg, fetchImpl) {
  await graph(`${encodeURIComponent(cfg.phoneNumberId)}/messages`, cfg, fetchImpl, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body, preview_url: false } }),
  });
}

// Handles every new message of one webhook delivery. Errors are logged by code only, never with the content.
async function handleDelivery(payload, deps) {
  for (const message of incomingMessages(payload)) {
    if (message.type === 'reaction' || !firstTime(`wa:${message.id}`)) continue;
    const key = `wa:${message.from}`;
    const image = message.type === 'image' && typeof message.image?.id === 'string'
      ? { load: () => downloadImage(message.image.id, deps.cfg, deps.fetchImpl) } : null;
    try {
      const reply = await answer({ key, image, text: message.type === 'text' ? message.text?.body : undefined }, deps);
      await sendText(message.from, reply, deps.cfg, deps.fetchImpl);
    } catch (error) {
      console.error('WhatsApp message failed', error.code || error.name);
    }
  }
}

module.exports = { config, signatureValid, incomingMessages, handleDelivery };
