const { migrate } = require('./migrate');

async function initDb() {
  const args = process.argv.slice(2);
  const schemaOnly = args.length === 1 && args[0] === '--schema-only';
  if (args.length && !schemaOnly) throw new Error('Expected only the optional --schema-only flag.');

  const { pool } = require('./pool');
  try {
    const client = await pool.connect();
    try {
      await migrate(client, { seed: !schemaOnly });
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }

  console.log(schemaOnly ? 'Initialized the Postgres schema.' : 'Initialized the Postgres schema and directory fixtures.');
}

initDb().catch((error) => {
  console.error('Database initialization failed:', error.message);
  process.exitCode = 1;
});
