const express = require('express');
const { pool } = require('../db/pool');
const { inTransaction } = require('../db/transaction');
const { authenticate, requireRole, verifyResourceAccess, isRecordId } = require('../middleware/auth');
const { logAudit } = require('../services/auditLogger');
const { STAGES, validityDays, openStatuses, registryStage, evaluateJourneyState, applyStepPatch } = require('../services/journeyEngine');
const { addMilestone, approveMilestone, paymentHistory, reconcileMilestones } = require('../services/paymentMilestones');
const { requestError: safetyError } = require('../services/safetyRecords');
const { checkAgency } = require('../services/agencyRegistry');
const { buildJourneyTrace } = require('../services/decisionTrace');

const router = express.Router();
router.use(authenticate);

const dayMs = 24 * 60 * 60 * 1000;
const simulatableSteps = new Set([2, 3]);
const listLimit = 200;
const alertActions = [
  'JOURNEY_CREATED', 'STEP_EXPIRED_ROLLBACK', 'STEP_FAILED_ROLLBACK', 'PAYMENT_FROZEN', 'PAYMENT_UNFROZEN',
  'FLIGHT_READINESS_REVOKED', 'FLIGHT_READY', 'NOMINEE_ALERT_DISPATCHED', 'STEP_OVERDUE', 'CLEARANCE_VALIDITY_OVERRIDDEN',
  'AGENCY_LICENCE_ALERT',
];
const stepKeys = ['status', 'completed_at', 'expires_at', 'retry_count', 'notes', 'due_at', 'overdue_alerted_for',
  'validity_override_reason'];

function toIso(value) {
  return value == null ? null : new Date(value).toISOString();
}

function normalizeStep(step) {
  return {
    ...step,
    completed_at: toIso(step.completed_at),
    expires_at: toIso(step.expires_at),
    due_at: toIso(step.due_at),
    overdue_alerted_for: toIso(step.overdue_alerted_for),
    validity_override_reason: step.validity_override_reason ?? null,
    retry_count: step.retry_count ?? 0,
    notes: step.notes ?? null,
  };
}

const journeyColumns = `j.id, j.worker_id, j.corridor_id, j.agency_id, j.overall_status, j.flight_ready,
            j.payment_frozen, j.created_at, j.updated_at,
            c.country, c.job_category, a.name AS agency_name, a.license_no AS agency_license, a.status AS agency_status`;
const journeyFrom = `FROM probashi_shield.journeys j
     JOIN probashi_shield.corridors c ON c.id = j.corridor_id
     LEFT JOIN probashi_shield.agencies a ON a.id = j.agency_id`;
const stepColumns = `id, journey_id, step_order, step_name, status, completed_at, expires_at, due_at, overdue_alerted_for,
  validity_override_reason, retry_count, notes, updated_at`;

async function loadJourney(db, journeyId, lock = false) {
  const { rows } = await db.query(
    `SELECT ${journeyColumns} ${journeyFrom} WHERE j.id = $1 ${lock ? 'FOR UPDATE OF j' : ''}`,
    [journeyId],
  );
  if (!rows[0]) return null;
  const { rows: steps } = await db.query(
    `SELECT ${stepColumns} FROM probashi_shield.journey_steps WHERE journey_id = $1 ORDER BY step_order`,
    [journeyId],
  );
  return { journey: rows[0], steps: steps.map(normalizeStep) };
}

// Unlocked batch read: journeys with their steps in one round trip (Supabase latency dominates).
async function loadJourneys(where, params) {
  const { rows } = await pool.query(
    `SELECT ${journeyColumns},
            (SELECT json_agg(s ORDER BY s.step_order)
             FROM (SELECT ${stepColumns} FROM probashi_shield.journey_steps WHERE journey_id = j.id) s) AS steps
     ${journeyFrom} ${where} ORDER BY j.created_at DESC, j.id DESC LIMIT ${listLimit}`,
    params,
  );
  return rows.map(({ steps, ...journey }) => ({ journey, steps: (steps ?? []).map(normalizeStep) }));
}

// A step past its target date that has not been reminded about for that date.
function needsOverdueAlert(step) {
  return step.overdue && step.overdue_alerted_for !== step.due_at;
}

function stateChanged(before, after) {
  const previous = new Map(before.steps.map(step => [step.step_order, step]));
  return after.steps.some(step => needsOverdueAlert(normalizeStep(step)))
    || after.steps.some(step => stepKeys.some(key => normalizeStep(step)[key] !== previous.get(step.step_order)?.[key]))
    || ['overall_status', 'flight_ready', 'payment_frozen'].some(key => before.journey[key] !== after.journey[key]);
}

// Reads are lock-free; only a journey whose evaluation changes (expiry, rollback) takes the locked write path.
// That write is the system's, like the scheduled sweep's (actor null): whoever happened to open the journey,
// a nominee or an administrator, did not cause the lapse and is not recorded as its actor.
async function currentState(before, now = new Date()) {
  const after = evaluateJourneyState(before.journey, before.steps, now);
  if (!stateChanged(before, after)) return { state: view(after), changed: false };
  return { state: await syncJourney(before.journey.id, null, 'auto_evaluation', now), changed: true };
}

function view({ journey, steps, recoveryPlan }) {
  return { journey, steps: steps.map(normalizeStep), recoveryPlan };
}

// Tells the caseworker assigned to each of the worker's open complaints that the worker's journey rolled back or
// recovered. Closed (resolved or rejected) cases and unassigned cases are skipped. The unique key on
// (caseworker, complaint, journey event) makes a second delivery of the same transition a no-op. The details
// name only stages and statuses; the caseworker still cannot open the journey itself.
async function notifyCaseworkers(client, { workerId, actorId, eventId, kind, details }) {
  const { rows: cases } = await client.query(
    `SELECT c.id, c.assigned_to FROM probashi_shield.complaints c
     JOIN probashi_shield.users u ON u.id = c.assigned_to AND u.role = 'caseworker'
     WHERE c.worker_id = $1 AND c.status NOT IN ('resolved', 'rejected')`,
    [workerId],
  );
  for (const complaint of cases) {
    const { rowCount } = await client.query(
      `INSERT INTO probashi_shield.caseworker_notifications (caseworker_id, complaint_id, journey_event_id, kind, details)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
      [complaint.assigned_to, complaint.id, eventId, kind, JSON.stringify(details)],
    );
    if (rowCount) {
      await logAudit({
        actorId, targetUserId: workerId, action: 'CASE_JOURNEY_ROLLBACK_ALERT', entityType: 'complaint',
        entityId: complaint.id, details: { kind, ...details },
      }, client);
    }
  }
}

// Writes the evaluated state and logs each self-healing transition it caused. A licence change passes
// nomineeReason (the nominee always hears why) and notifies caseworkers itself, citing its own alert.
async function persistState(client, before, after, actorId, trigger, { nomineeReason = null, caseworkersNotified = false } = {}) {
  const journeyId = before.journey.id;
  const workerId = before.journey.worker_id;
  const previous = new Map(before.steps.map(step => [step.step_order, step]));
  const steps = after.steps.map(normalizeStep);
  // Remember which target date each reminder was for, so the same missed date never alerts twice.
  const overdue = steps.filter(needsOverdueAlert);
  for (const step of overdue) step.overdue_alerted_for = step.due_at;

  for (const step of steps) {
    const prior = previous.get(step.step_order);
    if (stepKeys.some(key => step[key] !== prior[key])) {
      await client.query(
        `UPDATE probashi_shield.journey_steps
         SET status = $2, completed_at = $3, expires_at = $4, retry_count = $5, notes = $6,
             due_at = $7, overdue_alerted_for = $8, validity_override_reason = $9
         WHERE id = $1`,
        [prior.id, step.status, step.completed_at, step.expires_at, step.retry_count, step.notes,
          step.due_at, step.overdue_alerted_for, step.validity_override_reason],
      );
    }
  }

  const old = before.journey;
  const next = after.journey;
  if (old.overall_status !== next.overall_status || old.flight_ready !== next.flight_ready
      || old.payment_frozen !== next.payment_frozen) {
    await client.query(
      `UPDATE probashi_shield.journeys SET overall_status = $2, flight_ready = $3, payment_frozen = $4 WHERE id = $1`,
      [journeyId, next.overall_status, next.flight_ready, next.payment_frozen],
    );
  }

  const log = (action, details, targetUserId = workerId) => logAudit({
    actorId, targetUserId, action, entityType: 'journey', entityId: journeyId, details: { trigger, ...details },
  }, client);
  const reopened = steps.filter(step => step.status === 'reopened' && previous.get(step.step_order).status !== 'reopened')
    .map(({ step_order: stepOrder, step_name: stepName }) => ({ stepOrder, stepName }));
  const expired = steps.filter(step => step.status === 'expired' && previous.get(step.step_order).status === 'passed');
  const rollbackEvents = [];
  for (const step of expired) {
    rollbackEvents.push(await log('STEP_EXPIRED_ROLLBACK', {
      stepOrder: step.step_order,
      stepName: step.step_name,
      expiredAt: previous.get(step.step_order).expires_at,
      reopenedSteps: reopened,
    }));
  }
  if (!expired.length && reopened.length) {
    const failed = steps.filter(step => step.status === 'failed').map(step => step.step_order);
    rollbackEvents.push(await log('STEP_FAILED_ROLLBACK', { failedSteps: failed, reopenedSteps: reopened }));
  }
  if (old.flight_ready && !next.flight_ready) await log('FLIGHT_READINESS_REVOKED', {});
  if (!old.flight_ready && next.flight_ready) await log('FLIGHT_READY', {});

  const frozenChanged = old.payment_frozen !== next.payment_frozen;
  let recoveryEvent = null;
  if (frozenChanged) {
    const event = await log(next.payment_frozen ? 'PAYMENT_FROZEN' : 'PAYMENT_UNFROZEN', {
      reason: after.recoveryPlan.paymentFrozenReason,
    });
    if (!next.payment_frozen) recoveryEvent = event;
  }
  if (!caseworkersNotified && (rollbackEvents[0] || recoveryEvent)) {
    await notifyCaseworkers(client, {
      workerId, actorId,
      eventId: rollbackEvents[0] ?? recoveryEvent,
      kind: rollbackEvents[0] ? 'journey_rollback' : 'journey_recovered',
      details: {
        overallStatus: next.overall_status,
        paymentFrozen: next.payment_frozen,
        expiredSteps: expired.map(step => step.step_name),
        reopenedCount: reopened.length,
      },
    });
  }
  for (const step of overdue) {
    await log('STEP_OVERDUE', { stepOrder: step.step_order, stepName: step.step_name, dueAt: step.due_at });
  }
  if (frozenChanged || expired.length || overdue.length || nomineeReason) {
    const { rows: [consent] } = await client.query(
      `SELECT nominee_id FROM probashi_shield.journey_consents
       WHERE journey_id = $1 AND nominee_id IS NOT NULL AND revoked_at IS NULL`, [journeyId],
    );
    const reason = nomineeReason
      ?? (frozenChanged || expired.length ? (next.payment_frozen ? 'blocked' : 'recovered') : 'overdue');
    if (consent) {
      await log('NOMINEE_ALERT_DISPATCHED', {
        status: next.overall_status, reason, overdueSteps: overdue.map(step => step.step_order),
      }, consent.nominee_id);
    }
  }
  const milestones = await reconcileMilestones(client, next, steps, actorId, trigger);
  return { ...after, steps, milestones };
}

// Loads, re-evaluates expiry, and persists any rollback in one locked transaction.
function syncJourney(journeyId, actorId, trigger = 'auto_evaluation', now = new Date()) {
  return inTransaction(async (client) => {
    const before = await loadJourney(client, journeyId, true);
    if (!before) return null;
    const after = evaluateJourneyState(before.journey, before.steps, now);
    return view(await persistState(client, before, after, actorId, trigger));
  });
}

// Scheduled sweep (rollback event source): finds journeys where a passed clearance has lapsed (by its recorded date or,
// without an administrator override, by its validity rule) or an open stage has passed its target date without a
// reminder, and runs the same locked evaluation a read would, so the payment freeze, the overdue reminder and
// the nominee alert happen even if nobody opens the app.
// The actor is null (system). syncJourney re-evaluates under a row lock, so racing a request or another
// server instance is safe and a journey is never rolled back twice.
async function sweepExpiredJourneys({ now = new Date(), db = pool, sync = syncJourney, limit = listLimit } = {}) {
  const { rows } = await db.query(
    `SELECT DISTINCT s.journey_id FROM probashi_shield.journey_steps s
     JOIN probashi_shield.journeys j ON j.id = s.journey_id
     WHERE j.overall_status <> 'completed' AND (
       (s.status = 'passed' AND (s.expires_at < $1 OR (s.validity_override_reason IS NULL
         AND s.completed_at + make_interval(days => ($3::jsonb ->> s.step_name)::int) < $1)))
       OR (s.status = ANY($4::text[]) AND s.due_at < $1 AND s.overdue_alerted_for IS DISTINCT FROM s.due_at))
     ORDER BY s.journey_id LIMIT $2`,
    [now, limit, JSON.stringify(validityDays), [...openStatuses]],
  );
  const swept = [];
  const failed = [];
  for (const { journey_id: journeyId } of rows) {
    try {
      await sync(journeyId, null, 'scheduled_sweep', now);
      swept.push(String(journeyId));
    } catch (error) {
      // One bad journey must not stop the rest; the next sweep retries it.
      failed.push(String(journeyId));
      console.error('Journey sweep failed', journeyId, error.code || error.name);
    }
  }
  return { swept, failed };
}

function validateJourneyId(req, res, next) {
  if (!isRecordId(req.params.id)) return res.status(400).json({ error: 'Journey ID must be a valid record ID.' });
  return next();
}

async function getJourneyOwner(req) {
  const { rows } = await pool.query(
    'SELECT worker_id FROM probashi_shield.journeys WHERE id = $1',
    [req.params.id],
  );
  const [journey] = rows;
  return journey ? {
    workerId: journey.worker_id, entityType: 'journey', entityId: req.params.id,
  } : null;
}

const journeyAccess = [validateJourneyId, verifyResourceAccess(getJourneyOwner)];

function logRegistryCheck(client, actorId, workerId, journeyId, registry) {
  const { status, source, official, licenseNo, checkedAt } = registry;
  return logAudit({
    actorId, targetUserId: workerId, action: 'AGENCY_REGISTRY_CHECKED', entityType: 'journey', entityId: journeyId,
    details: { agencyStatus: status, licenseNo, source, official, checkedAt, passed: registry.verified },
  }, client);
}

function requestError(status, message) {
  return Object.assign(new Error(message), { status, expose: true });
}

function sendError(res, error) {
  if (error.expose || (error.status >= 400 && error.status < 500 && error.message)) {
    return res.status(error.status).json({ error: error.message, ...(error.publicCode ? { code: error.publicCode } : {}) });
  }
  throw error;
}

function bodyOf(req) {
  return req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
}

router.post('/', requireRole('worker', 'admin'), async (req, res) => {
  const { agencyId, corridorId, workerId: requestedWorker } = bodyOf(req);
  if (!isRecordId(agencyId) || !isRecordId(corridorId)) {
    return res.status(400).json({ error: 'agencyId and corridorId must be valid record IDs.' });
  }

  let workerId = req.user.id;
  if (req.user.role === 'admin') {
    if (!isRecordId(requestedWorker)) return res.status(400).json({ error: 'Admins must supply the workerId.' });
    workerId = requestedWorker;
  } else if (requestedWorker !== undefined && String(requestedWorker) !== String(req.user.id)) {
    await logAudit({
      actorId: req.user.id,
      targetUserId: isRecordId(requestedWorker) ? requestedWorker : null,
      action: 'UNAUTHORIZED_ACCESS_ATTEMPT',
      entityType: 'endpoint',
      entityId: req.user.id,
      details: { method: req.method, path: '/api/journeys', role: req.user.role, reason: 'foreign workerId' },
    }).catch(() => {});
    return res.status(403).json({ error: 'Forbidden' });
  }

  try {
    const journeyId = await inTransaction(async (client) => {
      const { rows: workers } = await client.query("SELECT id FROM probashi_shield.users WHERE id = $1 AND role = 'worker'", [workerId]);
      const registry = await checkAgency(client, agencyId);
      const { rows: corridors } = await client.query('SELECT id FROM probashi_shield.corridors WHERE id = $1', [corridorId]);
      if (!workers[0]) throw requestError(422, 'The journey owner must be an existing worker account.');
      if (!registry) throw requestError(422, 'The agency does not exist in the registry.');
      if (!corridors[0]) throw requestError(422, 'The corridor does not exist.');
      if (!registry.verified) {
        throw Object.assign(requestError(422,
          `The agency is "${registry.status}" in the directory. Only a verified agency can start a journey.`), { publicCode: 'agencyNotVerified' });
      }

      const { rows } = await client.query(
        `INSERT INTO probashi_shield.journeys (worker_id, corridor_id, agency_id)
         VALUES ($1, $2, $3) RETURNING id`,
        [workerId, corridorId, agencyId],
      );
      const id = rows[0].id;
      await client.query(
        `INSERT INTO probashi_shield.journey_steps (journey_id, step_name)
         SELECT $1, unnest($2::text[])`,
        [id, STAGES],
      );
      await logAudit({
        actorId: req.user.id,
        targetUserId: workerId,
        action: 'JOURNEY_CREATED',
        entityType: 'journey',
        entityId: id,
        details: { agencyId, corridorId, agencyStatus: registry.status },
      }, client);
      // Stage 1 is the registry check itself: it passes here, from the lookup above, not from a worker's click.
      await client.query(
        `UPDATE probashi_shield.journey_steps SET status = 'passed', completed_at = now()
         WHERE journey_id = $1 AND step_order = $2`, [id, registryStage],
      );
      await logRegistryCheck(client, req.user.id, workerId, id, registry);
      return id;
    });
    return res.status(201).json(await syncJourney(journeyId, req.user.id, 'created'));
  } catch (error) {
    return sendError(res, error);
  }
});

router.get('/', requireRole('worker', 'admin'), async (req, res) => {
  const scope = {
    worker: ['WHERE j.worker_id = $1', [req.user.id]],
    admin: ['', []],
  }[req.user.role];
  const journeys = [];
  for (const before of await loadJourneys(...scope)) {
    const { state } = await currentState(before);
    if (state) journeys.push(state);
  }
  return res.json({ journeys });
});

function loadAlerts(journeyId) {
  return pool.query(
    `SELECT id, action, details, created_at FROM probashi_shield.audit_logs
     WHERE entity_type = 'journey' AND entity_id = $1 AND action = ANY($2::text[])
     ORDER BY created_at DESC, id DESC LIMIT 20`,
    [journeyId, alertActions],
  ).then(({ rows }) => rows);
}

router.get('/:id', ...journeyAccess, async (req, res) => {
  // Read state and alerts together; re-read alerts only if evaluation just wrote new ones.
  const [[before], earlyAlerts] = await Promise.all([
    loadJourneys('WHERE j.id = $1', [req.params.id]),
    loadAlerts(req.params.id),
  ]);
  if (!before) return res.status(404).json({ error: 'Not Found' });
  const { state, changed } = await currentState(before);
  if (!state) return res.status(404).json({ error: 'Not Found' });
  const alerts = changed ? await loadAlerts(req.params.id) : earlyAlerts;
  return res.json({ ...state, alerts });
});

// Decision trace: the journey's automated decisions as detect, verify, rule, decide and act steps, newest first.
// Same access as the journey itself (its worker and administrators; nominees use journey sharing). Actors appear
// only as a role ("system", "worker", "administrator").
router.get('/:id/trace', ...journeyAccess, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT l.id, l.action, l.details, l.created_at, l.actor_id, u.role AS actor_role
     FROM probashi_shield.audit_logs l
     LEFT JOIN probashi_shield.users u ON u.id = l.actor_id
     WHERE (l.entity_type = 'journey' AND l.entity_id = $1)
        OR (l.entity_type = 'payment_milestone'
            AND l.entity_id IN (SELECT id FROM probashi_shield.payment_milestones WHERE journey_id = $1))
     ORDER BY l.id LIMIT 1000`,
    [req.params.id],
  );
  const { rows: alerts } = await pool.query(
    `SELECT journey_event_id, count(*)::int AS count FROM probashi_shield.caseworker_notifications
     WHERE journey_event_id = ANY($1::bigint[]) GROUP BY journey_event_id`,
    [rows.map(row => row.id)],
  );
  const caseworkerAlerts = new Map(alerts.map(row => [String(row.journey_event_id), row.count]));
  return res.json({ decisions: buildJourneyTrace(rows, caseworkerAlerts) });
});

function withPaymentState(req, action) {
  return inTransaction(async client => {
    const before = await loadJourney(client, req.params.id, true);
    if (!before) throw safetyError(404, 'Journey unavailable.', 'recordUnavailable');
    const evaluated = evaluateJourneyState(before.journey, before.steps);
    const state = await persistState(client, before, evaluated, req.user.id, 'milestone_check');
    return action(client, state);
  });
}

router.get('/:id/payments', ...journeyAccess, async (req, res) => {
  const result = await withPaymentState(req, async (client, state) => ({
    milestones: state.milestones, history: await paymentHistory(client, state.journey.id),
  }));
  return res.json(result);
});

router.post('/:id/payments', ...journeyAccess, requireRole('worker'), async (req, res) => {
  const { stepOrder, amountBdt } = bodyOf(req);
  if (!Number.isInteger(stepOrder) || stepOrder < 1 || stepOrder > STAGES.length
      || (typeof amountBdt !== 'string' && typeof amountBdt !== 'number')
      || !/^\d{1,10}(?:\.\d{1,2})?$/.test(String(amountBdt)) || Number(amountBdt) <= 0) {
    throw safetyError(400, 'Choose a stage and a positive amount with at most two decimal places.', 'paymentInput');
  }
  const milestone = await withPaymentState(req, (client, state) => (
    addMilestone(client, state.journey, state.steps, req.user.id, stepOrder, amountBdt)
  ));
  if (!milestone) throw safetyError(409, 'A payment milestone already exists for this stage.', 'paymentDuplicate');
  return res.status(201).json({ milestone });
});

router.post('/:id/payments/:milestoneId/approve', ...journeyAccess, requireRole('worker'), async (req, res) => {
  if (!isRecordId(req.params.milestoneId)) throw safetyError(400, 'Invalid milestone ID.', 'paymentInput');
  const milestone = await withPaymentState(req, (client, state) => {
    const record = state.milestones.find(row => String(row.id) === req.params.milestoneId);
    return ['eligible', 'approved'].includes(record?.status)
      ? approveMilestone(client, state.journey, record, req.user.id) : record;
  });
  // Return an error after the transaction commits so a newly detected expiry is still recorded.
  if (!milestone) throw safetyError(404, 'Milestone unavailable.', 'recordUnavailable');
  if (milestone.status !== 'approved') throw safetyError(409, 'The required stages have not been passed.', 'paymentUnavailable');
  return res.json({ milestone });
});

router.patch('/:id/steps/:stepOrder', ...journeyAccess, async (req, res) => {
  if (!/^[1-7]$/.test(req.params.stepOrder)) {
    return res.status(400).json({ error: 'stepOrder must be an integer from 1 to 7.' });
  }
  const stepOrder = Number(req.params.stepOrder);
  try {
    const state = await inTransaction(async (client) => {
      const before = await loadJourney(client, req.params.id, true);
      if (!before) throw requestError(404, 'Not Found');
      const after = applyStepPatch(before.journey, before.steps, stepOrder, req.body, new Date(), { role: req.user.role });
      const prior = before.steps.find(step => step.step_order === stepOrder);
      const updated = after.steps.find(step => step.step_order === stepOrder);
      await logAudit({
        actorId: req.user.id,
        targetUserId: before.journey.worker_id,
        action: 'STEP_UPDATED',
        entityType: 'journey',
        entityId: before.journey.id,
        details: {
          stepOrder, stepName: updated.step_name, from: prior.status, to: updated.status,
          retryCount: updated.retry_count, fields: Object.keys(bodyOf(req)),
        },
      }, client);
      if (updated.validity_override_reason && updated.validity_override_reason !== prior.validity_override_reason) {
        await logAudit({
          actorId: req.user.id,
          targetUserId: before.journey.worker_id,
          action: 'CLEARANCE_VALIDITY_OVERRIDDEN',
          entityType: 'journey',
          entityId: before.journey.id,
          details: {
            stepOrder, stepName: updated.step_name, ruleDays: validityDays[updated.step_name],
            from: prior.expires_at, to: updated.expires_at, reason: updated.validity_override_reason,
          },
        }, client);
      }
      return view(await persistState(client, before, after, req.user.id, 'step_update'));
    });
    return res.json(state);
  } catch (error) {
    return sendError(res, error);
  }
});

// Re-runs the registry check for stage 1, for example after the worker recorded it as failed. It passes only if the
// agency is currently verified in the directory; otherwise the stage stays as it is and the result is recorded.
router.post('/:id/agency-check', ...journeyAccess, async (req, res) => {
  const result = await inTransaction(async (client) => {
    const before = await loadJourney(client, req.params.id, true);
    if (!before) throw requestError(404, 'Not Found');
    const registry = before.journey.agency_id ? await checkAgency(client, before.journey.agency_id) : null;
    const current = evaluateJourneyState(before.journey, before.steps);
    const stage = current.steps.find(step => step.step_order === registryStage);
    if (!registry) throw requestError(422, 'This journey has no agency from the registry.');
    await logRegistryCheck(client, req.user.id, before.journey.worker_id, before.journey.id, registry);
    if (!registry.verified || stage.status === 'passed') {
      return { state: view(await persistState(client, before, current, req.user.id, 'registry_check')), registry };
    }
    const after = applyStepPatch(before.journey, before.steps, registryStage, { status: 'passed' }, new Date(), { role: 'registry' });
    return { state: view(await persistState(client, before, after, req.user.id, 'registry_check')), registry };
  });
  const { verified, status, source, official, checkedAt } = result.registry;
  return res.status(verified ? 200 : 409).json({
    ...result.state, registry: { verified, status, source, official, checkedAt },
    ...(verified ? {} : { error: `The agency is "${status}" in the directory, so agency verification cannot pass.` }),
  });
});

router.post('/:id/simulate-expiry', ...journeyAccess, async (req, res) => {
  if (process.env.DEMO_MODE !== 'true') return res.status(404).json({ error: 'Not Found' });
  const { stepOrder: rawOrder = 2 } = bodyOf(req);
  const stepOrder = Number(rawOrder);
  if (!(typeof rawOrder === 'number' || (typeof rawOrder === 'string' && /^\d$/.test(rawOrder)))
      || !simulatableSteps.has(stepOrder)) {
    return res.status(400).json({ error: 'stepOrder must be 2 (medical) or 3 (police_clearance).' });
  }

  try {
    const state = await inTransaction(async (client) => {
      const now = new Date();
      const before = await loadJourney(client, req.params.id, true);
      if (!before) throw requestError(404, 'Not Found');
      const current = evaluateJourneyState(before.journey, before.steps, now);
      const step = current.steps.find(row => row.step_order === stepOrder);
      if (step.status !== 'passed') {
        throw requestError(409, `Pass step ${stepOrder} (${step.step_name}) before simulating its expiry.`);
      }
      // Backdate the clearance to yesterday; the engine then expires it and rolls back.
      const backdated = new Date(now.getTime() - dayMs).toISOString();
      const simulated = current.steps.map(row => (row.step_order === stepOrder ? { ...row, expires_at: backdated } : row));
      const after = evaluateJourneyState(current.journey, simulated, now);
      // Record the backdated deadline as the step's expiry so the log shows when it lapsed.
      before.steps = before.steps.map(row => (row.step_order === stepOrder ? { ...row, expires_at: backdated } : row));
      const result = await persistState(client, before, after, req.user.id, 'simulated_expiry');
      return { ...view(result), simulation: { stepOrder, stepName: step.step_name, backdatedExpiresAt: backdated } };
    });
    return res.json(state);
  } catch (error) {
    return sendError(res, error);
  }
});

// Threat response, one journey. The caller holds the agency row lock. A licence that is no longer verified fails
// stage 1, so the self-healing engine reopens later stages, revokes flight readiness and freezes payments. A
// licence verified again passes stage 1 through the registry, as the agency check would. The alert names the
// agency, the change, its reason and its source; the nominee and the worker's caseworkers hear about it.
async function respondOnJourney(client, journeyId, change) {
  const { agency, from, to, reason, source, sourceUrl, eventId, actorId, now } = change;
  const before = await loadJourney(client, journeyId, true);
  if (!before || before.journey.overall_status === 'completed') return null;
  const current = evaluateJourneyState(before.journey, before.steps, now);
  const stage = current.steps.find(step => step.step_order === registryStage);
  const restored = to === 'verified';
  let response = 'none';
  let after = current;
  if (!restored && stage.status !== 'failed') {
    after = applyStepPatch(before.journey, before.steps, registryStage, { status: 'failed' }, now, { role: 'registry' });
    response = 'rolled_back';
  } else if (restored && stage.status === 'failed') {
    after = applyStepPatch(before.journey, before.steps, registryStage, { status: 'passed' }, now, { role: 'registry' });
    response = 'restored';
  }
  const workerId = before.journey.worker_id;
  const registry = await checkAgency(client, agency.id);
  await logRegistryCheck(client, actorId, workerId, journeyId, registry);
  const alertId = await logAudit({
    actorId, targetUserId: workerId, action: 'AGENCY_LICENCE_ALERT', entityType: 'journey', entityId: journeyId,
    details: {
      trigger: 'agency_status_change', agencyId: agency.id, agencyName: agency.name, licenseNo: agency.license_no,
      from, to, reason, source, sourceUrl, eventId, response,
    },
  }, client);
  const state = await persistState(client, before, after, actorId, 'agency_status_change', {
    nomineeReason: restored ? 'agency_restored' : 'agency_licence', caseworkersNotified: true,
  });
  await notifyCaseworkers(client, {
    workerId, actorId, eventId: alertId, kind: 'agency_licence_change',
    details: { agencyName: agency.name, from, to, response, overallStatus: state.journey.overall_status, paymentFrozen: state.journey.payment_frozen },
  });
  return {
    journeyId: String(journeyId), response,
    overallStatus: state.journey.overall_status, paymentFrozen: state.journey.payment_frozen,
  };
}

// Changes an agency's licence status and responds on every journey still before departure, in the caller's
// transaction: all of it happens or none does. Used by the administrator route today and the registry sync later.
// Returns null for an unknown agency and { unchanged: true } when the status is already the requested one.
async function changeAgencyStatus(client, { agencyId, status, reason, source, sourceUrl = null, actorId = null, now = new Date() }) {
  const { rows: [agency] } = await client.query(
    'SELECT id, name, license_no, status FROM probashi_shield.agencies WHERE id = $1 FOR UPDATE', [agencyId],
  );
  if (!agency) return null;
  if (agency.status === status) return { agency, unchanged: true, journeys: [] };
  const from = agency.status;
  await client.query('UPDATE probashi_shield.agencies SET status = $2 WHERE id = $1', [agencyId, status]);
  const { rows: [event] } = await client.query(
    `INSERT INTO probashi_shield.agency_status_events (agency_id, from_status, to_status, reason, source, source_url, actor_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, created_at`,
    [agencyId, from, status, reason, source, sourceUrl, actorId],
  );
  await logAudit({
    actorId, targetUserId: null, action: 'AGENCY_STATUS_CHANGED', entityType: 'agency', entityId: agencyId,
    details: { name: agency.name, licenseNo: agency.license_no, from, to: status, reason, source, sourceUrl, eventId: event.id },
  }, client);
  const { rows } = await client.query(
    `SELECT id FROM probashi_shield.journeys WHERE agency_id = $1 AND overall_status <> 'completed' ORDER BY id`, [agencyId],
  );
  const journeys = [];
  for (const { id } of rows) {
    const result = await respondOnJourney(client, id, {
      agency, from, to: status, reason, source, sourceUrl, eventId: event.id, actorId, now,
    });
    if (result) journeys.push(result);
  }
  const affected = journeys.filter(journey => journey.response !== 'none').length;
  await client.query('UPDATE probashi_shield.agency_status_events SET journeys_affected = $2 WHERE id = $1', [event.id, affected]);
  return {
    agency: { ...agency, status },
    event: { id: String(event.id), from, to: status, reason, source, sourceUrl, createdAt: event.created_at, journeysAffected: affected },
    journeys,
  };
}

module.exports = router;
module.exports.sweepExpiredJourneys = sweepExpiredJourneys;
module.exports.changeAgencyStatus = changeAgencyStatus;
