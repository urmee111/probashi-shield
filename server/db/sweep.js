// Runs the journey expiry sweep once and exits, for an external scheduler (for example a Render cron job or
// Supabase pg_cron calling a worker). The web service also sweeps on a timer, but only while it is awake;
// a scheduled run processes lapses, rollbacks and overdue reminders while it sleeps. Exits 1 if a journey
// failed (the next run retries it). Safe to run alongside the web service: each journey is re-evaluated
// under a row lock and never rolled back twice.
const { pool } = require('./pool');
const { sweepExpiredJourneys } = require('../routes/journeys');

sweepExpiredJourneys()
  .then(({ swept, failed }) => {
    console.log(`Journey sweep: ${swept.length} processed${failed.length ? `, ${failed.length} to retry (${failed.join(', ')})` : ''}.`);
    if (failed.length) process.exitCode = 1;
  })
  .catch((error) => {
    console.error('Journey sweep failed', error.code || error.name);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
