// The single place the journey asks "may this agency recruit?". Today the answer comes from the demo
// directory table, which holds synthetic fixtures, so every result says official: false. The GovSync phase
// replaces the lookup with a government-sourced registry and reports its own source and check time;
// callers depend only on this result shape, never on the agencies table directly.
const demoSource = 'demo_directory';

async function checkAgency(db, agencyId) {
  const { rows: [agency] } = await db.query(
    'SELECT id, name, license_no, status FROM probashi_shield.agencies WHERE id = $1', [agencyId],
  );
  if (!agency) return null;
  return {
    agencyId: agency.id,
    licenseNo: agency.license_no,
    status: agency.status,
    // Only an explicit "verified" passes. Flagged, revoked and any future status (for example suspended) do not.
    verified: agency.status === 'verified',
    source: demoSource,
    official: false,
    checkedAt: new Date().toISOString(),
  };
}

module.exports = { checkAgency };
