const { STATUS_CODES } = require('node:http');
const express = require('express');
const cors = require('cors');
const { checkConnection } = require('./db/pool');
const authRoutes = require('./routes/auth');
const directoryRoutes = require('./routes/directory');
const scamRoutes = require('./routes/scam');
const documentRoutes = require('./routes/documents');
const pathwayRoutes = require('./routes/pathways');
const journeyRoutes = require('./routes/journeys');
const adminRoutes = require('./routes/admin');
const assistantRoutes = require('./routes/assistant');
const riskRoutes = require('./routes/risk');
const complaintRoutes = require('./routes/complaints');
const sharingRoutes = require('./routes/sharing');
const agencyAccountRoutes = require('./routes/agencyAccounts');
const whatsappRoutes = require('./routes/whatsapp');
const telegramRoutes = require('./routes/telegram');
const { registerWebhook } = require('./services/telegramBot');

const app = express();

app.disable('x-powered-by');
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS || 0);
if (Number.isSafeInteger(trustProxyHops) && trustProxyHops > 0) app.set('trust proxy', trustProxyHops);
else if (process.env.NODE_ENV === 'production') {
  // Behind a hosting proxy every request would share the proxy's address and one rate-limit bucket.
  console.warn('TRUST_PROXY_HOPS is not set: rate limits will treat all clients behind the proxy as one address.');
}
const origins = new Set((process.env.CLIENT_ORIGINS || 'http://localhost:5173').split(',').map(value => value.trim()));
app.use(cors({ origin: (origin, callback) => callback(null, origins.has(origin)), exposedHeaders: ['Content-Disposition'] }));
app.use('/api', (_req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  next();
});
// Before express.json: the WhatsApp webhook checks its signature on the raw body.
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/telegram', telegramRoutes);
app.use(express.json());

app.get('/api/health', async (_req, res) => {
  try {
    await checkConnection();
    return res.json({ status: 'ok', database: 'up' });
  } catch {
    return res.status(503).json({ status: 'unavailable', database: 'down' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/pathways', pathwayRoutes);
app.use('/api/journeys', journeyRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/assistant', assistantRoutes);
app.use('/api/risk', riskRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/sharing', sharingRoutes);
app.use('/api/agency-accounts', agencyAccountRoutes);
app.use('/api/scam', scamRoutes);
app.use(['/api/directory', '/api'], directoryRoutes);

app.use((_req, res) => res.status(404).json({ error: 'Not Found' }));

app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);

  const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599
    ? error.status
    : 500;
  if (status >= 500) console.error('Request failed', error.code || error.name);
  if (status < 500 && error.expose === true && error.publicCode) {
    return res.status(status).json({ error: error.message, code: error.publicCode });
  }
  return res.status(status).json({ error: STATUS_CODES[status] || 'Request Failed' });
});

// Runs the journey expiry sweep on a timer. JOURNEY_SWEEP_INTERVAL_MS sets the period (default 60 s,
// minimum 10 s); 0 turns it off. A tick is skipped while the previous one is still running.
function startJourneySweep() {
  const raw = process.env.JOURNEY_SWEEP_INTERVAL_MS;
  const every = raw === undefined || raw === '' ? 60_000 : Number(raw);
  if (!Number.isFinite(every) || every <= 0) {
    console.log('Journey expiry sweep is off.');
    return;
  }
  const period = Math.max(every, 10_000);
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const { swept, failed } = await journeyRoutes.sweepExpiredJourneys();
      if (swept.length) console.log(`Journey sweep rolled back journey(s) ${swept.join(', ')}.`);
      if (failed.length) console.error(`Journey sweep will retry journey(s) ${failed.join(', ')}.`);
    } catch (error) {
      console.error('Journey sweep failed', error.code || error.name);
    } finally {
      running = false;
    }
  };
  tick();
  setInterval(tick, period).unref();
  console.log(`Journey expiry sweep runs every ${period / 1000} s.`);
}

// Syncs the BMET RAIMS registry from inside the web service, which the uptime ping keeps awake (Render's
// free plan has no cron jobs). Off unless REGISTRY_SYNC=on. Checks hourly; syncOnce itself fetches at most
// once every 20 hours, failed attempts included.
function startRegistrySync() {
  if (process.env.REGISTRY_SYNC !== 'on') {
    console.log('RAIMS registry sync is off (set REGISTRY_SYNC=on to enable).');
    return;
  }
  const { syncOnce } = require('./db/raimsSync');
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await syncOnce();
    } catch (error) {
      console.error(error.message);
    } finally {
      running = false;
    }
  };
  tick();
  setInterval(tick, 3600_000).unref();
  console.log('RAIMS registry sync is on (checked hourly, fetched at most daily).');
}

if (require.main === module) {
  const port = Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Set PORT to a valid TCP port in server/.env.');
  }
  if (!process.env.JWT_SECRET) throw new Error('Set JWT_SECRET in server/.env.');

  app.listen(port, () => {
    console.log(`ShottiKina API listening on port ${port}`);
    // Open a few database connections now so early requests (some run queries in parallel) skip the ~2 s TLS handshake.
    Promise.all([checkConnection(), checkConnection(), checkConnection()])
      .catch(error => console.error('Database warm-up failed', error.code || error.name));
    startJourneySweep();
    startRegistrySync();
    // Render gives the service's public address; PUBLIC_URL overrides it elsewhere.
    registerWebhook(process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL)
      .then(on => on && console.log('Telegram bot webhook registered.'))
      .catch(error => console.error('Telegram webhook registration failed', error.code || error.name));
  });
}

module.exports = app;
