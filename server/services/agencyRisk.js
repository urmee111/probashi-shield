// Only reviewed evidence contributes. Require two reporters and distinct file hashes
// within the same agency, destination, visa category and pattern before publishing.
async function reviewedSignals(db) {
  const { rows } = await db.query(
    `SELECT r.agency_id, r.corridor_id, c.country, r.visa_category, r.pattern,
            count(DISTINCT r.reporter_id)::int AS report_count
     FROM probashi_shield.risk_reports r
     JOIN probashi_shield.safety_evidence e ON e.report_id = r.id
     JOIN probashi_shield.corridors c ON c.id = r.corridor_id
     WHERE r.status = 'corroborated'
     GROUP BY r.agency_id, r.corridor_id, c.country, r.visa_category, r.pattern
     HAVING count(DISTINCT r.reporter_id) >= 2 AND count(DISTINCT e.sha256) >= 2
     ORDER BY r.agency_id, r.corridor_id, r.visa_category, r.pattern`,
  );
  return rows;
}

module.exports = { reviewedSignals };
