const assert = require('node:assert/strict');
const test = require('node:test');
const { STAGES, applyStepPatch, evaluateJourneyState } = require('../services/journeyEngine');

const now = new Date('2026-01-01T00:00:00Z');

function initialState() {
  const steps = STAGES.map((step_name, index) => ({
    step_order: index + 1, step_name, status: 'pending', notes: null,
    retry_count: 0, completed_at: null, expires_at: null,
  }));
  return evaluateJourneyState({ id: 1 }, steps, now);
}

// Stage 1 is passed by the registry check in the API; the engine accepts that pass only from role 'registry'.
function patch(state, stepOrder, changes, at = now) {
  const role = stepOrder === 1 && changes.status === 'passed' ? 'registry' : 'worker';
  return applyStepPatch(state.journey, state.steps, stepOrder, changes, at, { role });
}

function passThrough(order) {
  let state = initialState();
  for (let index = 1; index <= order; index += 1) state = patch(state, index, { status: 'passed' });
  return state;
}

test('only the registry check can pass agency verification', () => {
  const initial = initialState();
  for (const role of ['worker', 'admin']) {
    assert.throws(() => applyStepPatch(initial.journey, initial.steps, 1, { status: 'passed' }, now, { role }), { status: 409 });
  }
  const failed = applyStepPatch(initial.journey, initial.steps, 1, { status: 'failed' }, now, { role: 'worker' });
  assert.equal(failed.steps[0].status, 'failed');
  assert.throws(() => applyStepPatch(failed.journey, failed.steps, 1, { status: 'passed' }, now, { role: 'worker' }), { status: 409 });
  const rechecked = applyStepPatch(failed.journey, failed.steps, 1, { status: 'passed' }, now, { role: 'registry' });
  assert.equal(rechecked.steps[0].status, 'passed');
  assert.equal(rechecked.steps[0].retry_count, 1);
});

test('passing checks prerequisites and only unlocks flight after six current passes', () => {
  const initial = initialState();
  assert.throws(() => patch(initial, 2, { status: 'passed' }), { status: 400 });
  assert.equal(initial.steps[1].completed_at, null);
  let state = passThrough(5);
  assert.equal(state.journey.flight_ready, false);
  state = patch(state, 6, { status: 'passed' });
  assert.equal(state.journey.flight_ready, true);
  assert.equal(state.journey.overall_status, 'ready_for_flight');
  state = patch(state, 7, { status: 'passed' });
  assert.equal(state.journey.overall_status, 'completed');
  state = patch(state, 3, { status: 'failed' });
  assert.equal(state.journey.flight_ready, false);
  assert.equal(state.steps[6].status, 'reopened');
});

test('medical expiry reopens passed/in-progress steps only and is idempotent', () => {
  let state = passThrough(4);
  assert.equal(state.steps[1].expires_at, '2026-04-01T00:00:00.000Z');
  assert.equal(state.steps[2].expires_at, '2026-06-30T00:00:00.000Z');
  state = patch(state, 5, { status: 'in_progress' });
  const deadline = new Date(state.steps[1].expires_at);
  const atDeadline = evaluateJourneyState(state.journey, state.steps, deadline);
  assert.equal(atDeadline.steps[1].status, 'passed');
  const after = new Date(deadline.getTime() + 1);
  const expired = evaluateJourneyState(state.journey, state.steps, after);
  assert.deepEqual(expired.steps.map(step => step.status), [
    'passed', 'expired', 'reopened', 'reopened', 'reopened', 'pending', 'pending',
  ]);
  assert.ok(expired.steps.slice(2, 5).every(step => step.completed_at === null && step.expires_at === null));
  assert.equal(expired.journey.payment_frozen, true);
  assert.equal(expired.journey.overall_status, 'blocked_recovery');
  assert.equal(expired.recoveryPlan.nextRequiredAction.stepName, 'medical');
  assert.deepEqual(evaluateJourneyState(expired.journey, expired.steps, after), expired);
  assert.equal(state.steps[1].status, 'passed');
  assert.throws(() => patch(expired, 2, { status: 'in_progress' }, after), { status: 409 });

  const renewed = patch(expired, 2, { status: 'passed' }, after);
  assert.equal(renewed.steps[1].retry_count, 1);
  assert.equal(renewed.steps[1].expires_at, '2026-06-30T00:00:00.001Z');
  assert.equal(renewed.journey.payment_frozen, false);
  assert.equal(renewed.journey.flight_ready, false);
  assert.throws(() => patch(renewed, 4, { status: 'passed' }, after), { status: 400 });
  const police = patch(renewed, 3, { status: 'passed' }, after);
  assert.equal(police.steps[2].retry_count, 1);
  assert.deepEqual(patch(police, 3, { status: 'passed' }, after), police);
});

test('recovery plan lists every blocker, reopened steps, and the next action', () => {
  let state = passThrough(5);
  state = patch(state, 5, { status: 'failed' });
  state = patch(state, 2, { expiresAt: '2025-12-31' });
  assert.deepEqual(state.recoveryPlan.blockedBySteps.map(step => step.stepOrder), [2, 5]);
  assert.deepEqual(state.recoveryPlan.reopenedSteps.map(step => step.stepOrder), [3, 4]);
  assert.ok(state.recoveryPlan.paymentFrozenReason.includes('step 2 (medical) is expired'));
  state = patch(state, 2, { status: 'passed' });
  assert.equal(state.journey.payment_frozen, true);
  assert.equal(state.recoveryPlan.nextRequiredAction.stepOrder, 3);
  for (const order of [3, 4, 5]) state = patch(state, order, { status: 'passed' });
  assert.equal(state.journey.payment_frozen, false);
  assert.equal(state.steps[4].retry_count, 1);
  assert.deepEqual(state.recoveryPlan.blockedBySteps, []);
  assert.equal(state.recoveryPlan.paymentFrozenReason, null);
});

const medicalRule = '2026-04-01T00:00:00.000Z'; // passed on 2026-01-01 + 90 days

test('a recorded validity can be shortened, notes keep it, and invalid dates are refused', () => {
  let state = passThrough(2);
  assert.throws(() => patch(state, 2, { expiresAt: '2026-02-30' }), { status: 400 });
  state = patch(state, 2, { expiresAt: '2026-02-11T01:00:00+01:00' });
  assert.equal(state.steps[1].expires_at, '2026-02-11T00:00:00.000Z');
  state = patch(state, 2, { notes: 'Clearance verified' });
  assert.equal(state.steps[1].expires_at, '2026-02-11T00:00:00.000Z');
  assert.equal(state.steps[1].notes, 'Clearance verified');
  assert.throws(() => patch(state, 2, { status: 'pending' }), { status: 409 });
  state = patch(state, 2, { expiresAt: null });
  assert.equal(state.steps[1].expires_at, medicalRule);
});

test('a worker cannot extend clearance validity by any route found in the audit', () => {
  const passed = passThrough(2);
  const late = '2099-12-31';
  // 1. Extending a passed clearance.
  assert.throws(() => patch(passed, 2, { expiresAt: late }), { status: 403 });
  // 2. Passing and extending in the same request.
  assert.throws(() => patch(passThrough(1), 2, { status: 'passed', expiresAt: late }), { status: 403 });
  // 3. Pre-setting validity on a pending clearance, to be kept on pass.
  assert.throws(() => patch(passThrough(1), 2, { expiresAt: late }), { status: 409 });
  // 4. A target date never becomes validity.
  let state = patch(passThrough(1), 2, { dueAt: late });
  state = patch(state, 2, { status: 'passed' });
  assert.equal(state.steps[1].expires_at, medicalRule);
  assert.equal(state.steps[1].due_at, '2099-12-31T00:00:00.000Z');
  // 5. A pending step that still carries an old expiry (written before this fix) gets only the rule on pass.
  const legacy = passThrough(1);
  legacy.steps[1] = { ...legacy.steps[1], expires_at: '2099-12-31T00:00:00.000Z' };
  assert.equal(patch(legacy, 2, { status: 'passed' }).steps[1].expires_at, medicalRule);
  // 6. Re-passing after expiry.
  const lapsed = new Date('2026-04-02T00:00:00Z');
  const expired = evaluateJourneyState(passed.journey, passed.steps, lapsed);
  assert.equal(expired.steps[1].status, 'expired');
  assert.throws(() => patch(expired, 2, { status: 'passed', expiresAt: late }, lapsed), { status: 403 });
  assert.equal(patch(expired, 2, { status: 'passed' }, lapsed).steps[1].expires_at, '2026-07-01T00:00:00.000Z');
  // 7. A stored validity past the rule (written before this fix) is clamped and still expires on time.
  const stored = passThrough(2);
  stored.steps[1] = { ...stored.steps[1], expires_at: '2099-12-31T00:00:00.000Z' };
  assert.equal(evaluateJourneyState(stored.journey, stored.steps, now).steps[1].expires_at, medicalRule);
  assert.equal(evaluateJourneyState(stored.journey, stored.steps, lapsed).steps[1].status, 'expired');
  // 8. Stages without a validity rule take no validity date, and only administrators may override.
  assert.throws(() => patch(passThrough(4), 4, { expiresAt: '2026-03-01' }), { status: 400 });
  assert.throws(() => patch(passed, 2, { expiresAt: late, overrideReason: 'I would like a longer clearance.' }), { status: 403 });
});

test('an administrator override needs a reason, is bounded, and ends at the next pass', () => {
  const passed = passThrough(2);
  const admin = (state, changes, at = now) => applyStepPatch(state.journey, state.steps, 2, changes, at, { role: 'admin' });
  assert.throws(() => admin(passed, { expiresAt: '2026-06-01' }), { status: 400 });
  assert.throws(() => admin(passed, { expiresAt: '2026-06-01', overrideReason: 'short' }), { status: 400 });
  assert.throws(() => admin(passed, { expiresAt: '2027-01-02', overrideReason: 'Embassy accepts a 12-month certificate.' }), { status: 400 });
  assert.throws(() => admin(passed, { overrideReason: 'Embassy accepts a 12-month certificate.' }), { status: 400 });
  const overridden = admin(passed, { expiresAt: '2026-06-01', overrideReason: 'Embassy accepts a 6-month certificate.' });
  assert.equal(overridden.steps[1].expires_at, '2026-06-01T00:00:00.000Z');
  assert.equal(overridden.steps[1].validity_override_reason, 'Embassy accepts a 6-month certificate.');
  const april = new Date('2026-04-15T00:00:00Z');
  assert.equal(evaluateJourneyState(overridden.journey, overridden.steps, april).steps[1].status, 'passed');
  assert.equal(evaluateJourneyState(overridden.journey, overridden.steps, new Date('2026-06-02T00:00:00Z')).steps[1].status, 'expired');
  // A worker's own shorter date replaces the override.
  const shortened = patch(overridden, 2, { expiresAt: '2026-03-01' });
  assert.equal(shortened.steps[1].validity_override_reason, null);
  // Failing an earlier stage reopens the clearance and clears the override.
  const reopened = patch(overridden, 1, { status: 'failed' });
  assert.equal(reopened.steps[1].status, 'reopened');
  assert.equal(reopened.steps[1].validity_override_reason, null);
});

test('target dates can be set on all seven stages and only raise an overdue reminder', () => {
  let state = initialState();
  for (let order = 1; order <= STAGES.length; order += 1) {
    const date = `2026-0${order}-15`;
    state = patch(state, order, { dueAt: date });
    assert.equal(state.steps[order - 1].due_at, `${date}T00:00:00.000Z`);
    assert.equal(state.steps[order - 1].expires_at, null);
  }
  state = patch(state, 1, { status: 'passed' });
  const later = new Date('2026-03-20T00:00:00Z');
  const evaluated = evaluateJourneyState(state.journey, state.steps, later);
  // Stage 1 is passed (not overdue); stages 2 and 3 have missed their dates; the rest are still ahead.
  assert.deepEqual(evaluated.steps.map(step => step.overdue), [false, true, true, false, false, false, false]);
  assert.deepEqual(evaluated.recoveryPlan.overdueSteps.map(step => step.stepOrder), [2, 3]);
  assert.deepEqual(evaluated.steps.map(step => step.status), ['passed', 'pending', 'pending', 'pending', 'pending', 'pending', 'pending']);
  assert.equal(evaluated.journey.payment_frozen, false);
  assert.equal(evaluated.journey.overall_status, 'in_progress');
  assert.equal(patch(state, 2, { dueAt: null }).steps[1].due_at, null);
  assert.throws(() => patch(state, 2, { dueAt: '1999-12-31' }), { status: 400 });
});

test('once the worker has flown, a clearance lapsing later does not roll the journey back', () => {
  const completed = passThrough(7);
  assert.equal(completed.journey.overall_status, 'completed');
  const later = new Date('2027-06-01T00:00:00Z');
  const after = evaluateJourneyState(completed.journey, completed.steps, later);
  assert.equal(after.journey.overall_status, 'completed');
  assert.equal(after.journey.payment_frozen, false);
  assert.ok(after.steps.every(step => step.status === 'passed'));

  // The same lapse on a journey that has not flown yet still rolls back and freezes payments.
  const ready = passThrough(6);
  const blocked = evaluateJourneyState(ready.journey, ready.steps, later);
  assert.equal(blocked.journey.overall_status, 'blocked_recovery');
  assert.equal(blocked.journey.payment_frozen, true);
});
