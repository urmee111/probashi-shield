const { pool } = require('../db/pool');
const { maskDeep } = require('./sensitiveData');

// Details are masked (phone, email, passport, NID) on the way in: free text such as an administrator's
// reason must not put a personal identifier into the append-only log, where it could never be removed.
// Returns the new audit row's id, so dependent records (for example caseworker notifications) can cite it.
async function logAudit({ actorId = null, targetUserId = null, action, entityType, entityId, details = null }, client = pool) {
  const result = await client.query(
    `INSERT INTO probashi_shield.audit_logs (actor_id, target_user_id, action, entity_type, entity_id, details)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [actorId, targetUserId, action, entityType, entityId, details === null ? null : JSON.stringify(maskDeep(details))],
  );
  return result?.rows?.[0]?.id ?? null;
}

module.exports = { logAudit };
