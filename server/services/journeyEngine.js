const STAGES = Object.freeze([
  'agency_verification', 'medical', 'police_clearance', 'training',
  'immigration_clearance', 'visa', 'flight',
]);

// Clearance validity rules (days from the pass). A clearance can never stay valid longer than its rule,
// except through an administrator override with a recorded reason, capped at overrideMaxDays.
const validityDays = Object.freeze({ medical: 90, police_clearance: 180 });
const overrideMaxDays = 365;
const dayMs = 24 * 60 * 60 * 1000;
const statuses = new Set(['pending', 'in_progress', 'passed', 'failed', 'expired', 'reopened']);
// Stages a worker is still working towards; only these can be overdue against their target date.
const openStatuses = new Set(['pending', 'in_progress', 'reopened']);
const patchFields = new Set(['status', 'notes', 'dueAt', 'expiresAt', 'overrideReason']);
// Stage 1 is passed only by a registry check (role 'registry'), never by a worker's or administrator's click.
const registryStage = 1;

function isBlocker(step) {
  return step.status === 'failed' || step.status === 'expired';
}

function describeStep(step) {
  return { stepOrder: step.step_order, stepName: step.step_name, status: step.status };
}

function ruleExpiry(step) {
  const days = validityDays[step.step_name];
  if (!days || step.completed_at == null) return null;
  return new Date(new Date(step.completed_at).getTime() + days * dayMs);
}

// The validity a passed clearance actually has: the recorded date, never later than the rule allows
// unless an administrator recorded an override. Records written before the cap existed are clamped here.
function effectiveExpiry(step) {
  const cap = ruleExpiry(step);
  if (!cap || step.validity_override_reason) return step.expires_at ?? null;
  const recorded = step.expires_at == null ? null : new Date(step.expires_at);
  return (recorded && recorded < cap ? recorded : cap).toISOString();
}

function buildRecoveryPlan(steps, blockers) {
  const next = steps.find(step => step.status !== 'passed');
  const blockerNames = blockers.map(step => `step ${step.step_order} (${step.step_name}) is ${step.status}`);
  let instruction = null;
  if (next) {
    instruction = blockers.length
      ? `Pass step ${next.step_order} (${next.step_name}). Payments unfreeze once no step is expired or failed.`
      : `Pass step ${next.step_order} (${next.step_name}) to continue the journey.`;
  }
  return {
    blockedBySteps: blockers.map(describeStep),
    reopenedSteps: steps.filter(step => step.status === 'reopened').map(describeStep),
    overdueSteps: steps.filter(step => step.overdue).map(step => ({ ...describeStep(step), dueAt: step.due_at })),
    paymentFrozenReason: blockers.length
      ? `Payments are frozen because ${blockerNames.join(' and ')}. Later steps stay reopened until ${blockers.length > 1 ? 'they are' : 'it is'} revalidated.`
      : null,
    nextRequiredAction: next ? {
      stepOrder: next.step_order,
      stepName: next.step_name,
      requiredStatus: 'passed',
      instruction,
    } : null,
  };
}

function evaluateJourneyState(journey, steps, now = new Date()) {
  const time = new Date(now).getTime();
  const ordered = steps.map(step => ({ ...step })).sort((a, b) => a.step_order - b.step_order);
  // Find every expired clearance before reopening dependants, so simultaneous
  // expirations are retained as independent blockers. Once the worker has flown
  // (completed), a clearance lapsing afterwards no longer matters.
  const departed = journey.overall_status === 'completed';
  for (const step of ordered) {
    if (step.status === 'passed') step.expires_at = effectiveExpiry(step);
    if (!departed && step.status === 'passed' && step.expires_at != null && new Date(step.expires_at).getTime() < time) {
      step.status = 'expired';
    }
  }
  const blockers = ordered.filter(isBlocker);
  const firstBlocker = blockers[0];
  if (firstBlocker) {
    for (const step of ordered) {
      if (step.step_order > firstBlocker.step_order && (step.status === 'passed' || step.status === 'in_progress')) {
        step.status = 'reopened';
        step.completed_at = null;
        step.expires_at = null;
        step.validity_override_reason = null;
      }
    }
  }
  // A missed target date is a reminder, never a rollback: it changes no status and freezes nothing.
  for (const step of ordered) {
    step.overdue = !departed && openStatuses.has(step.status) && step.due_at != null && new Date(step.due_at).getTime() < time;
  }
  const passed = new Set(ordered.filter(step => step.status === 'passed').map(step => step.step_order));
  const flightReady = !firstBlocker && STAGES.slice(0, 6).every((_, index) => passed.has(index + 1));
  let overallStatus = 'in_progress';
  if (firstBlocker) overallStatus = 'blocked_recovery';
  else if (flightReady) overallStatus = passed.has(7) ? 'completed' : 'ready_for_flight';
  return {
    journey: { ...journey, overall_status: overallStatus, flight_ready: flightReady, payment_frozen: !!firstBlocker },
    steps: ordered,
    recoveryPlan: buildRecoveryPlan(ordered, blockers),
  };
}

function reject(status, message) {
  throw Object.assign(new Error(message), { status });
}

function parseDate(value, field) {
  if (value === null) return null;
  const iso = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2}))?$/;
  const match = typeof value === 'string' && iso.exec(value);
  const date = match && new Date(value);
  const calendarDay = match && new Date(match[1]);
  if (!match || !Number.isFinite(date.getTime()) || !Number.isFinite(calendarDay.getTime())
      || calendarDay.toISOString().slice(0, 10) !== match[1] || date.getUTCFullYear() < 2000 || date.getUTCFullYear() > 2100) {
    reject(400, `${field} must be an ISO date or a timestamp with a timezone.`);
  }
  return date.toISOString();
}

// Applies a worker's or administrator's step change.
// - dueAt: the worker's own target date for any stage. Missing it raises an overdue reminder only.
// - expiresAt: the validity of a passed medical or police clearance. Anyone may record an earlier date
//   (for example the date printed on the certificate). Only an administrator may go past the rule,
//   with overrideReason, up to overrideMaxDays after the pass.
function applyStepPatch(journey, steps, stepOrder, patch, now = new Date(), { role = 'worker' } = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)
      || !Object.keys(patch).length || Object.keys(patch).some(key => !patchFields.has(key))) {
    reject(400, 'Supply status, notes, dueAt, or expiresAt to update a step.');
  }
  if (Object.hasOwn(patch, 'status') && !statuses.has(patch.status)) reject(400, 'Invalid step status.');
  if (patch.notes != null && (typeof patch.notes !== 'string' || patch.notes.includes('\0'))) {
    reject(400, 'notes must be text or null.');
  }
  const due = Object.hasOwn(patch, 'dueAt') ? parseDate(patch.dueAt, 'dueAt') : undefined;
  const expiry = Object.hasOwn(patch, 'expiresAt') ? parseDate(patch.expiresAt, 'expiresAt') : undefined;
  let overrideReason = null;
  if (Object.hasOwn(patch, 'overrideReason')) {
    if (expiry === undefined || expiry === null) reject(400, 'overrideReason is only accepted with an expiresAt date.');
    if (role !== 'admin') reject(403, 'Only an administrator can extend a clearance beyond its validity rule.');
    overrideReason = typeof patch.overrideReason === 'string' ? patch.overrideReason.trim() : '';
    if (overrideReason.length < 10 || overrideReason.length > 500 || overrideReason.includes('\0')) {
      reject(400, 'overrideReason must be 10 to 500 characters.');
    }
  }
  const state = evaluateJourneyState(journey, steps, now);
  const step = state.steps.find(row => row.step_order === stepOrder);
  if (!step) reject(400, 'stepOrder must be an integer from 1 to 7.');

  const previous = step.status;
  const status = patch.status ?? previous;
  const recovery = isBlocker(step) || previous === 'reopened';
  if (status !== previous) {
    if (status === 'reopened' || (status === 'expired' && previous !== 'passed')) {
      reject(409, 'Only a passed step can expire. Downstream steps reopen through rollback.');
    }
    if ((status === 'pending' || status === 'in_progress') && (recovery || previous === 'passed')) {
      reject(409, 'Revalidate this step by passing it, or record a failure.');
    }
    if (status === 'passed' && stepOrder === registryStage && role !== 'registry') {
      reject(409, 'Agency verification comes from the agency registry, not a manual pass. Run the registry check instead.');
    }
    if (status === 'passed') {
      for (let order = 1; order < stepOrder; order += 1) {
        if (!state.steps.some(row => row.step_order === order && row.status === 'passed')) {
          reject(400, `Pass prerequisite step ${order} (${STAGES[order - 1]}) first.`);
        }
      }
      // Every pass, first or renewed, starts the full rule-based validity from now.
      step.completed_at = new Date(now).toISOString();
      step.validity_override_reason = null;
      step.expires_at = ruleExpiry(step)?.toISOString() ?? null;
      if (recovery) step.retry_count = (step.retry_count ?? 0) + 1;
    } else if (status !== 'expired') {
      step.completed_at = null;
    }
    step.status = status;
  }
  if (expiry !== undefined) {
    if (!validityDays[step.step_name]) {
      reject(400, 'Only medical and police clearances have a validity period. Use dueAt for a target date.');
    }
    if (step.status !== 'passed') reject(409, 'Record a validity date only on a passed clearance.');
    const cap = ruleExpiry(step);
    if (expiry === null) {
      step.expires_at = cap?.toISOString() ?? null;
      step.validity_override_reason = null;
    } else if (!cap || new Date(expiry) <= cap) {
      step.expires_at = expiry;
      step.validity_override_reason = null;
    } else if (!overrideReason) {
      reject(role === 'admin' ? 400 : 403,
        role === 'admin'
          ? `This date is past the ${validityDays[step.step_name]}-day validity rule. Add overrideReason to record an exception.`
          : `A ${step.step_name.replace('_', ' ')} is valid for ${validityDays[step.step_name]} days. Validity cannot be extended.`);
    } else if (new Date(expiry).getTime() > new Date(step.completed_at).getTime() + overrideMaxDays * dayMs) {
      reject(400, `An override cannot exceed ${overrideMaxDays} days after the clearance was passed.`);
    } else {
      step.expires_at = expiry;
      step.validity_override_reason = overrideReason;
    }
  }
  if (due !== undefined) step.due_at = due;
  if (Object.hasOwn(patch, 'notes')) step.notes = patch.notes;
  return evaluateJourneyState(state.journey, state.steps, now);
}

module.exports = { STAGES, validityDays, overrideMaxDays, openStatuses, registryStage, evaluateJourneyState, applyStepPatch };
