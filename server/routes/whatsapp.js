const express = require('express');
const { pool } = require('../db/pool');
const { config, signatureValid, handleDelivery } = require('../services/whatsappBot');

const router = express.Router();

// Meta's one-time check when the webhook is set up: echo the challenge only for our verify token.
router.get('/webhook', (req, res) => {
  const cfg = config();
  if (!cfg) return res.status(404).json({ error: 'Not Found' });
  const { 'hub.mode': mode, 'hub.verify_token': token, 'hub.challenge': challenge } = req.query;
  if (mode !== 'subscribe' || token !== cfg.verifyToken || typeof challenge !== 'string') return res.sendStatus(403);
  return res.type('text/plain').send(challenge);
});

// Incoming messages. The body stays raw so the signature can be checked on Meta's exact bytes. We answer 200 at
// once and work afterwards, because Meta sends a message again if the answer is slow.
router.post('/webhook', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
  const cfg = config();
  if (!cfg) return res.status(404).json({ error: 'Not Found' });
  if (!signatureValid(req.body, req.get('X-Hub-Signature-256'), cfg.appSecret)) return res.sendStatus(401);
  let payload;
  try { payload = JSON.parse(req.body.toString('utf8')); } catch { return res.sendStatus(200); }
  res.sendStatus(200);
  handleDelivery(payload, { db: pool, cfg, fetchImpl: fetch }).catch(error => console.error('WhatsApp delivery failed', error.code || error.name));
});

module.exports = router;
