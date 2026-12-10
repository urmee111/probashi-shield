const express = require('express');
const { pool } = require('../db/pool');
const { authenticate } = require('../middleware/auth');
const { recommendPathways, validateConstraints } = require('../services/pathwayOptimizer');
const { reviewedSignals } = require('../services/agencyRisk');

const router = express.Router();

router.post('/recommend', authenticate, async (req, res) => {
  const { constraints, error } = validateConstraints(req.body);
  if (error) return res.status(400).json({ error });

  const [{ rows: corridors }, { rows: agencies }, signals] = await Promise.all([
    pool.query(
      `SELECT id, country, job_category, max_legal_fee_bdt, min_expected_salary_bdt,
              max_expected_salary_bdt, corridor_risk_level, rule_source,
              to_char(effective_date, 'YYYY-MM-DD') AS effective_date
       FROM probashi_shield.corridors
       ORDER BY lower(country), lower(job_category) NULLS FIRST, id`,
    ),
    pool.query(
      `SELECT id, name, license_no, status, risk_score
       FROM probashi_shield.agencies
       WHERE status = $1
       ORDER BY lower(name), id`,
      ['verified'],
    ),
    reviewedSignals(pool),
  ]);

  const result = recommendPathways({ constraints, corridors, agencies });
  for (const pathway of [...result.pathways, ...result.closestAlternatives]) {
    pathway.riskSignals = signals.filter(signal => String(signal.agency_id) === String(pathway.agency.id)
      && String(signal.corridor_id) === String(pathway.corridor.id));
  }
  return res.json(result);
});

module.exports = router;
