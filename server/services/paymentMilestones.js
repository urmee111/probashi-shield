const { logAudit } = require('./auditLogger');

const fields = 'id, step_order, amount_bdt, status, created_at';
const blockers = new Set(['failed', 'expired', 'reopened']);
const timelineActions = ['MILESTONE_CREATED', 'MILESTONE_STATUS_CHANGED', 'MILESTONE_APPROVED'];

function eligibility(steps, order) {
  const byOrder = new Map(steps.map(step => [step.step_order, step]));
  const requirements = Array.from({ length: order }, (_, index) => {
    const step = byOrder.get(index + 1);
    return { stepOrder: index + 1, status: step?.status ?? 'pending' };
  }).filter(step => step.status !== 'passed');
  const status = requirements.some(step => blockers.has(step.status)) ? 'blocked' : requirements.length ? 'waiting' : 'eligible';
  return { status, requirements };
}

function logMilestone(client, journey, actorId, action, milestone, details) {
  return logAudit({ actorId, targetUserId: journey.worker_id, entityType: 'payment_milestone', entityId: milestone.id, action,
    details: { stepOrder: milestone.step_order, ...details } }, client);
}

// Called only with the parent journey locked. An invalidated approval returns to
// eligible after recovery, and a worker can explicitly approve it again.
async function reconcileMilestones(client, journey, steps, actorId, trigger) {
  const { rows } = await client.query(
    `SELECT ${fields} FROM probashi_shield.payment_milestones WHERE journey_id = $1 ORDER BY step_order`, [journey.id],
  );
  for (const milestone of rows) {
    const decision = eligibility(steps, milestone.step_order);
    const next = milestone.status === 'approved' && decision.status === 'eligible' ? 'approved' : decision.status;
    if (next !== milestone.status) {
      await client.query('UPDATE probashi_shield.payment_milestones SET status = $2 WHERE id = $1', [milestone.id, next]);
      await logMilestone(client, journey, actorId, 'MILESTONE_STATUS_CHANGED', milestone, {
        from: milestone.status, to: next, requirements: decision.requirements, trigger,
      });
      milestone.status = next;
    }
    milestone.requirements = decision.requirements;
  }
  return rows;
}

async function addMilestone(client, journey, steps, actorId, stepOrder, amount) {
  const decision = eligibility(steps, stepOrder);
  const { rows: [milestone] } = await client.query(
    `INSERT INTO probashi_shield.payment_milestones (journey_id, step_order, amount_bdt, status)
     VALUES ($1, $2, $3, $4) ON CONFLICT (journey_id, step_order) DO NOTHING RETURNING ${fields}`,
    [journey.id, stepOrder, amount, decision.status],
  );
  if (!milestone) return null;
  await logMilestone(client, journey, actorId, 'MILESTONE_CREATED', milestone, { to: decision.status, amountBdt: milestone.amount_bdt });
  return { ...milestone, requirements: decision.requirements };
}

async function approveMilestone(client, journey, milestone, actorId) {
  if (milestone.status === 'approved') return milestone;
  await client.query("UPDATE probashi_shield.payment_milestones SET status = 'approved' WHERE id = $1", [milestone.id]);
  await logMilestone(client, journey, actorId, 'MILESTONE_APPROVED', milestone, { from: 'eligible', to: 'approved' });
  return { ...milestone, status: 'approved' };
}

async function paymentHistory(client, journeyId) {
  const { rows } = await client.query(
    `SELECT l.id, l.entity_id, l.action, l.details, l.created_at FROM probashi_shield.audit_logs l
     JOIN probashi_shield.payment_milestones p ON p.id = l.entity_id
     WHERE l.entity_type = 'payment_milestone' AND p.journey_id = $1 AND l.action = ANY($2::text[])
     ORDER BY l.id DESC LIMIT 50`, [journeyId, timelineActions],
  );
  return rows;
}

module.exports = { eligibility, reconcileMilestones, addMilestone, approveMilestone, paymentHistory };
