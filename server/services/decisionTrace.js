const { validityDays } = require('./journeyEngine');

// Turns a journey's audit log into decision chains a person can follow: what was detected, which source was
// checked, which rule applied, what was decided and what the system did. Rows written by one transaction share
// its timestamp, so each timestamp is one decision. Steps carry codes and parameters, never prose, so the client
// can show them in English or Bangla. Groups that are only bookkeeping (a worker marking a stage) are skipped.

const actionSteps = {
  STEP_EXPIRED_ROLLBACK: (details) => ({ code: 'stagesReopened', params: { count: details.reopenedSteps?.length ?? 0 } }),
  STEP_FAILED_ROLLBACK: (details) => ({ code: 'stagesReopened', params: { count: details.reopenedSteps?.length ?? 0 } }),
  FLIGHT_READINESS_REVOKED: () => ({ code: 'flightRevoked' }),
  FLIGHT_READY: () => ({ code: 'flightReady' }),
  PAYMENT_FROZEN: () => ({ code: 'paymentsFrozen' }),
  PAYMENT_UNFROZEN: () => ({ code: 'paymentsReleased' }),
  NOMINEE_ALERT_DISPATCHED: (details) => ({ code: 'nomineeAlerted', params: { reason: details.reason ?? null } }),
};

function step(stage, code, params = {}) {
  return { stage, code, params };
}

function registryStep(rows) {
  const check = rows.find(row => row.action === 'AGENCY_REGISTRY_CHECKED')?.details;
  return check ? step('verify', 'registryChecked', {
    status: check.agencyStatus, source: check.source, official: check.official === true, passed: check.passed === true,
  }) : null;
}

function actions(rows, caseworkersAlerted) {
  const acts = rows.flatMap(row => (actionSteps[row.action] ? [actionSteps[row.action](row.details ?? {})] : []))
    // One "stages reopened" step per decision, and only when something actually reopened.
    .filter((act, index, all) => act.code !== 'stagesReopened'
      || (act.params.count > 0 && all.findIndex(other => other.code === 'stagesReopened') === index));
  const milestones = rows.filter(row => row.action === 'MILESTONE_STATUS_CHANGED');
  if (milestones.length) {
    acts.push({ code: 'milestonesChanged', params: { count: milestones.length, to: milestones[0].details?.to ?? null } });
  }
  if (caseworkersAlerted) acts.push({ code: 'caseworkersAlerted', params: { count: caseworkersAlerted } });
  return acts.map(act => step('act', act.code, act.params ?? {}));
}

function classify(rows, caseworkersAlerted) {
  const find = action => rows.find(row => row.action === action)?.details;
  const licence = find('AGENCY_LICENCE_ALERT');
  if (licence) {
    const restored = licence.to === 'verified';
    return ['agency_licence', [
      step('detect', 'licenceChanged', { agency: licence.agencyName, from: licence.from, to: licence.to, source: licence.source, reason: licence.reason }),
      registryStep(rows),
      step('rule', 'onlyVerified'),
      step('decide', restored ? 'stage1Restored' : 'stage1Failed'),
      ...actions(rows, caseworkersAlerted),
    ]];
  }
  const expired = rows.filter(row => row.action === 'STEP_EXPIRED_ROLLBACK').map(row => row.details);
  if (expired.length) {
    return ['clearance_expired', [
      ...expired.map(details => step('detect', 'clearanceExpired', { step: details.stepName, expiredAt: details.expiredAt })),
      ...expired.map(details => step('verify', 'validityRule', { step: details.stepName, days: validityDays[details.stepName] ?? null })),
      step('rule', 'orderedStages'),
      step('decide', 'rollback'),
      ...actions(rows, caseworkersAlerted),
    ]];
  }
  const failed = find('STEP_FAILED_ROLLBACK');
  if (failed) {
    return ['step_failed', [
      step('detect', 'stepFailed', { steps: failed.failedSteps ?? [] }),
      step('rule', 'orderedStages'),
      step('decide', 'rollback'),
      ...actions(rows, caseworkersAlerted),
    ]];
  }
  if (find('PAYMENT_UNFROZEN')) {
    return ['recovered', [
      step('detect', 'stageRevalidated'),
      step('rule', 'noBlockers'),
      step('decide', 'recovered'),
      ...actions(rows, caseworkersAlerted),
    ]];
  }
  const overdue = rows.filter(row => row.action === 'STEP_OVERDUE').map(row => row.details);
  if (overdue.length) {
    return ['overdue', [
      ...overdue.map(details => step('detect', 'targetMissed', { step: details.stepName, dueAt: details.dueAt })),
      step('rule', 'reminderOnly'),
      step('decide', 'noRollback'),
      ...actions(rows, caseworkersAlerted),
    ]];
  }
  const created = find('JOURNEY_CREATED');
  if (created) {
    return ['created', [
      step('detect', 'journeyRequested'),
      registryStep(rows),
      step('rule', 'onlyVerified'),
      step('decide', 'stage1Passed'),
      step('act', 'journeyStarted'),
    ]];
  }
  if (find('FLIGHT_READY')) {
    return ['flight_ready', [
      step('detect', 'allClearancesValid'),
      step('rule', 'sixStages'),
      step('decide', 'flightReady'),
      ...actions(rows, caseworkersAlerted),
    ]];
  }
  return null;
}

function actorOf(rows) {
  const actor = rows.find(row => row.actor_id != null);
  if (!actor) return 'system';
  return actor.actor_role === 'admin' ? 'administrator' : actor.actor_role ?? 'system';
}

// rows: audit entries for the journey and its payment milestones, oldest first, with actor_role.
// caseworkerAlerts: Map of audit id -> number of caseworker notifications that cite it.
function buildJourneyTrace(rows, caseworkerAlerts = new Map(), limit = 20) {
  const groups = new Map();
  for (const row of rows) {
    const key = new Date(row.created_at).toISOString();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const decisions = [];
  for (const [at, group] of groups) {
    const alerted = group.reduce((sum, row) => sum + (caseworkerAlerts.get(String(row.id)) ?? 0), 0);
    const result = classify(group, alerted);
    if (!result) continue;
    const [kind, steps] = result;
    decisions.push({
      id: String(group[0].id), at, kind, actor: actorOf(group),
      trigger: group.find(row => row.details?.trigger)?.details.trigger ?? null,
      steps: steps.filter(Boolean),
    });
  }
  return decisions.reverse().slice(0, limit);
}

module.exports = { buildJourneyTrace };
