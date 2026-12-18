const express = require('express');
const { pool } = require('../db/pool');
const { config, secretValid, handleUpdate } = require('../services/telegramBot');

const router = express.Router();

// Updates from Telegram. Each carries the secret the server gave Telegram when it registered the webhook. We
// answer 200 at once and work afterwards, because Telegram sends an update again if the answer is slow.
router.post('/webhook', express.json({ limit: '1mb' }), (req, res) => {
  const cfg = config();
  if (!cfg) return res.status(404).json({ error: 'Not Found' });
  if (!secretValid(req.get('X-Telegram-Bot-Api-Secret-Token'), cfg)) return res.sendStatus(401);
  res.sendStatus(200);
  handleUpdate(req.body, { db: pool, cfg, fetchImpl: fetch }).catch(error => console.error('Telegram update failed', error.code || error.name));
});

module.exports = router;
