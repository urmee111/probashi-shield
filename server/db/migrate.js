const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');

const migrationFiles = ['schema.sql', 'safety.sql'];

// Applies every migration (and optionally the directory fixtures) in one transaction under an
// advisory lock, so concurrent runs serialize and a failure leaves the database unchanged.
// Shared by `npm run db:init` and the migration tests so both exercise the same path.
async function migrate(client, { seed = false } = {}) {
  const files = seed ? [...migrationFiles, 'seed.sql'] : migrationFiles;
  const scripts = await Promise.all(files.map(file => readFile(path.join(__dirname, file), 'utf8')));
  await client.query('BEGIN');
  try {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('probashi_shield.db:init'))");
    for (const script of scripts) await client.query(script);
    // Record what ran (safety.sql creates the table), so a database's schema version can be checked. Line
    // endings are normalized so a Windows checkout records the same hash as Git's copy.
    for (const [index, file] of migrationFiles.entries()) {
      await client.query(
        `INSERT INTO probashi_shield.schema_migrations (file, sha256) VALUES ($1, $2)
         ON CONFLICT (file, sha256) DO UPDATE SET last_applied_at = now()`,
        [file, createHash('sha256').update(scripts[index].replace(/\r\n/g, '\n')).digest('hex')]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

module.exports = { migrate, migrationFiles };
