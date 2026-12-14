const { pool } = require('../db/pool');

// Counts a check made without signing in: one number per day, kind and outcome. No address, message, licence
// number or person is kept. Counting never fails the check itself, so a missing table only loses the count.
async function countPublicCheck(kind, outcome) {
  try {
    await pool.query(
      `INSERT INTO probashi_shield.public_check_counts (day, kind, outcome, checks)
       VALUES ((now() AT TIME ZONE 'Asia/Dhaka')::date, $1, $2, 1)
       ON CONFLICT (day, kind, outcome) DO UPDATE SET checks = public_check_counts.checks + 1`,
      [kind, outcome]);
  } catch (error) {
    console.error('Public check was not counted', error.code || error.name);
  }
}

module.exports = { countPublicCheck };
