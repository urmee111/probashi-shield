-- Additive, idempotent migration. `npm run db:init` applies it after schema.sql, in one transaction.
--
-- Access control lives in the API (server/middleware/auth.js and each route), not in the database.
-- This file deliberately creates NO row-level security policies: the API connects as the schema
-- owner, which PostgreSQL exempts from RLS, so policies would give false assurance. Database-level
-- tenant isolation is an open production-hardening task (FIX_PLAN.md P0-3 Option B).
--
-- The legacy journeys.nominee_id column grants no access; consent lives in journey_consents.
ALTER TABLE probashi_shield.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE probashi_shield.users ADD CONSTRAINT users_role_check
    CHECK (role IN ('worker', 'nominee', 'admin', 'caseworker', 'agency'));

CREATE TABLE IF NOT EXISTS probashi_shield.risk_reports (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    reporter_id BIGINT NOT NULL REFERENCES probashi_shield.users (id),
    agency_id BIGINT NOT NULL REFERENCES probashi_shield.agencies (id),
    corridor_id BIGINT NOT NULL REFERENCES probashi_shield.corridors (id),
    visa_category TEXT NOT NULL CHECK (visa_category IN ('work', 'visit', 'student', 'other', 'unknown')),
    pattern TEXT NOT NULL CHECK (pattern IN ('overcharge', 'fake_documents', 'contract_switch', 'passport_retention', 'other')),
    narrative TEXT NOT NULL CHECK (char_length(narrative) BETWEEN 10 AND 2000),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'corroborated', 'dismissed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_risk_reports_owner ON probashi_shield.risk_reports (reporter_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_risk_reports_cluster ON probashi_shield.risk_reports
    (agency_id, corridor_id, visa_category, pattern, status);

CREATE TABLE IF NOT EXISTS probashi_shield.complaints (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tracking_id UUID NOT NULL UNIQUE,
    worker_id BIGINT NOT NULL REFERENCES probashi_shield.users (id),
    assigned_to BIGINT REFERENCES probashi_shield.users (id),
    source_audit_id BIGINT REFERENCES probashi_shield.audit_checks (id) ON DELETE SET NULL,
    findings JSONB,
    subject TEXT NOT NULL CHECK (char_length(subject) BETWEEN 5 AND 120),
    description TEXT NOT NULL CHECK (char_length(description) BETWEEN 10 AND 3000),
    status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'under_review', 'action_required', 'resolved', 'rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_complaints_owner ON probashi_shield.complaints (worker_id, id DESC);
CREATE INDEX IF NOT EXISTS ix_complaints_caseworker ON probashi_shield.complaints (assigned_to, id DESC);

CREATE TABLE IF NOT EXISTS probashi_shield.safety_evidence (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    report_id BIGINT REFERENCES probashi_shield.risk_reports (id),
    complaint_id BIGINT REFERENCES probashi_shield.complaints (id),
    sha256 CHAR(64) NOT NULL,
    extension TEXT NOT NULL CHECK (extension IN ('png', 'jpg', 'pdf')),
    content BYTEA NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 2097152),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (num_nonnulls(report_id, complaint_id) = 1),
    UNIQUE (report_id, sha256),
    UNIQUE (complaint_id, sha256)
);

CREATE TABLE IF NOT EXISTS probashi_shield.journey_consents (
    journey_id BIGINT PRIMARY KEY REFERENCES probashi_shield.journeys (id) ON DELETE CASCADE,
    invite_email VARCHAR(254) NOT NULL,
    invite_hash CHAR(64) UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    nominee_id BIGINT REFERENCES probashi_shield.users (id),
    accepted_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    CHECK ((nominee_id IS NULL) = (accepted_at IS NULL))
);
CREATE INDEX IF NOT EXISTS ix_journey_consents_nominee ON probashi_shield.journey_consents (nominee_id)
    WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS probashi_shield.payment_milestones (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    journey_id BIGINT NOT NULL REFERENCES probashi_shield.journeys (id) ON DELETE CASCADE,
    step_order INTEGER NOT NULL CHECK (step_order BETWEEN 1 AND 7),
    amount_bdt NUMERIC(12,2) NOT NULL CHECK (amount_bdt > 0),
    status TEXT NOT NULL CHECK (status IN ('waiting', 'blocked', 'eligible', 'approved')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (journey_id, step_order)
);

-- A stage's target date (due_at, set by the worker) is separate from a clearance's validity (expires_at).
-- overdue_alerted_for records the target date already reminded about, so each date alerts once.
-- validity_override_reason is set only when an administrator extends validity past the rule.
ALTER TABLE probashi_shield.journey_steps
    ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS overdue_alerted_for TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS validity_override_reason TEXT
        CHECK (validity_override_reason IS NULL OR char_length(validity_override_reason) BETWEEN 10 AND 500);
-- Commit 52bb76a stored worker "deadlines" for unfinished stages in expires_at. Keep them as target dates.
UPDATE probashi_shield.journey_steps
SET due_at = coalesce(due_at, expires_at), expires_at = NULL
WHERE status IN ('pending', 'in_progress') AND expires_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_journey_steps_open_due
    ON probashi_shield.journey_steps (due_at) WHERE status IN ('pending', 'in_progress', 'reopened');

-- Links an agency-role login to one registry agency. Only an administrator may verify it.
CREATE TABLE IF NOT EXISTS probashi_shield.agency_accounts (
    user_id BIGINT PRIMARY KEY REFERENCES probashi_shield.users (id) ON DELETE CASCADE,
    agency_id BIGINT NOT NULL REFERENCES probashi_shield.agencies (id) ON DELETE CASCADE,
    verified BOOLEAN NOT NULL DEFAULT FALSE,
    verified_at TIMESTAMPTZ,
    verified_by BIGINT REFERENCES probashi_shield.users (id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (agency_id, user_id)
);

-- Agency representation workflow. A person asks to represent a registry agency from an account with no worker
-- records; an administrator approves (recording how representation was verified), rejects or later revokes.
-- verified stays the flag the API checks, and always equals status = 'approved'. This is ShottiKina's own
-- review of who speaks for an agency, not a government verification of the agency.
ALTER TABLE probashi_shield.agency_accounts
    ADD COLUMN IF NOT EXISTS status TEXT,
    ADD COLUMN IF NOT EXISTS statement TEXT,
    ADD COLUMN IF NOT EXISTS representation_method TEXT,
    ADD COLUMN IF NOT EXISTS representation_notes TEXT,
    ADD COLUMN IF NOT EXISTS decision_reason TEXT,
    ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ;
UPDATE probashi_shield.agency_accounts SET status = CASE WHEN verified THEN 'approved' ELSE 'pending' END WHERE status IS NULL;
ALTER TABLE probashi_shield.agency_accounts ALTER COLUMN status SET DEFAULT 'pending', ALTER COLUMN status SET NOT NULL;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'probashi_shield.agency_accounts'::regclass
                   AND conname = 'ck_agency_accounts_status') THEN
        ALTER TABLE probashi_shield.agency_accounts
            ADD CONSTRAINT ck_agency_accounts_status
                CHECK (status IN ('pending', 'approved', 'rejected', 'revoked') AND verified = (status = 'approved')),
            ADD CONSTRAINT ck_agency_accounts_method
                CHECK (representation_method IS NULL
                       OR representation_method IN ('licence_document', 'registered_phone', 'registered_email', 'in_person'));
    END IF;
END;
$$;

-- Dispute and correction requests from a verified agency to the administrators. They carry only the agency's
-- own message and the administrator's reply; no report, reporter, evidence or complaint is linked.
CREATE TABLE IF NOT EXISTS probashi_shield.agency_requests (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    agency_id BIGINT NOT NULL REFERENCES probashi_shield.agencies (id) ON DELETE CASCADE,
    requested_by BIGINT REFERENCES probashi_shield.users (id) ON DELETE SET NULL,
    kind TEXT NOT NULL CHECK (kind IN ('dispute', 'correction')),
    message TEXT NOT NULL CHECK (char_length(message) BETWEEN 10 AND 2000),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered')),
    response TEXT CHECK (response IS NULL OR char_length(response) BETWEEN 5 AND 2000),
    responded_by BIGINT REFERENCES probashi_shield.users (id) ON DELETE SET NULL,
    responded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_agency_requests_agency ON probashi_shield.agency_requests (agency_id, id DESC);

-- In-app inbox for caseworkers. One row per assigned open complaint per journey transition: the
-- journey_event_id is the audit row of the rollback or recovery, and the unique key makes a repeat
-- delivery of the same transition impossible.
CREATE TABLE IF NOT EXISTS probashi_shield.caseworker_notifications (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    caseworker_id BIGINT NOT NULL REFERENCES probashi_shield.users (id) ON DELETE CASCADE,
    complaint_id BIGINT NOT NULL REFERENCES probashi_shield.complaints (id) ON DELETE CASCADE,
    journey_event_id BIGINT NOT NULL REFERENCES probashi_shield.audit_logs (id),
    kind TEXT NOT NULL CHECK (kind IN ('journey_rollback', 'journey_recovered')),
    details JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    read_at TIMESTAMPTZ,
    UNIQUE (caseworker_id, complaint_id, journey_event_id)
);
CREATE INDEX IF NOT EXISTS ix_caseworker_notifications_inbox
    ON probashi_shield.caseworker_notifications (caseworker_id, id DESC);

-- Remove the row-level security policies an unreleased revision (commit 52bb76a) created.
-- They trusted client-settable settings and never applied to the API's connection role.
DO $$
DECLARE
    target RECORD;
BEGIN
    FOR target IN
        SELECT * FROM (VALUES
            ('documents', 'worker_documents'), ('journeys', 'worker_journeys'),
            ('journey_steps', 'worker_journey_steps'), ('risk_reports', 'worker_risk_reports'),
            ('complaints', 'worker_complaints'), ('safety_evidence', 'worker_evidence')
        ) AS policy (table_name, policy_name)
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON probashi_shield.%I', target.policy_name, target.table_name);
        EXECUTE format('ALTER TABLE probashi_shield.%I DISABLE ROW LEVEL SECURITY', target.table_name);
    END LOOP;
END;
$$;

-- Migration history: each file and content hash applied, with when it first and last ran. The files are
-- idempotent and always run in full, so this records which schema version a database has; it does not skip.
CREATE TABLE IF NOT EXISTS probashi_shield.schema_migrations (
    file TEXT NOT NULL,
    sha256 CHAR(64) NOT NULL,
    first_applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (file, sha256)
);

-- Sessions. Signing out records the token's id until it would have expired anyway; raising session_version
-- ends every session of one account (for example after disabling it).
ALTER TABLE probashi_shield.users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS probashi_shield.revoked_tokens (
    jti UUID PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES probashi_shield.users (id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_revoked_tokens_expires ON probashi_shield.revoked_tokens (expires_at);

-- Licence status changes and the threat response they started. 'suspended' joins the directory statuses; any
-- status other than 'verified' fails agency verification. Each change is one row: who or what reported it
-- (an administrator now, the registry sync later), why, and how many active journeys it rolled back.
ALTER TABLE probashi_shield.agencies DROP CONSTRAINT IF EXISTS agencies_status_check;
ALTER TABLE probashi_shield.agencies ADD CONSTRAINT agencies_status_check
    CHECK (status IN ('verified', 'flagged', 'revoked', 'suspended'));
CREATE TABLE IF NOT EXISTS probashi_shield.agency_status_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    agency_id BIGINT NOT NULL REFERENCES probashi_shield.agencies (id),
    from_status TEXT NOT NULL,
    to_status TEXT NOT NULL CHECK (to_status IN ('verified', 'flagged', 'revoked', 'suspended')),
    reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 10 AND 500),
    source TEXT NOT NULL CHECK (source IN ('administrator', 'registry_sync')),
    source_url TEXT,
    actor_id BIGINT REFERENCES probashi_shield.users (id) ON DELETE SET NULL,
    journeys_affected INTEGER NOT NULL DEFAULT 0 CHECK (journeys_affected >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (from_status <> to_status)
);
CREATE INDEX IF NOT EXISTS ix_agency_status_events_agency
    ON probashi_shield.agency_status_events (agency_id, id DESC);
ALTER TABLE probashi_shield.caseworker_notifications DROP CONSTRAINT IF EXISTS caseworker_notifications_kind_check;
ALTER TABLE probashi_shield.caseworker_notifications ADD CONSTRAINT caseworker_notifications_kind_check
    CHECK (kind IN ('journey_rollback', 'journey_recovered', 'agency_licence_change'));

-- Official licence registry (BMET RAIMS public page, read at most daily by db/raimsSync.js). Only licence
-- number, name, status and validity are kept: never phone numbers or addresses. Every fetch attempt is one
-- snapshot row; a failed fetch or parse changes nothing in registry_licences, so the last good data stays.
CREATE TABLE IF NOT EXISTS probashi_shield.registry_snapshots (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source TEXT NOT NULL CHECK (source IN ('raims')),
    source_url TEXT NOT NULL,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    outcome TEXT NOT NULL CHECK (outcome IN ('ok', 'failed')),
    content_sha256 CHAR(64),
    agency_count INTEGER CHECK (agency_count >= 0),
    parse_error_count INTEGER CHECK (parse_error_count >= 0),
    status_counts JSONB,
    changes_count INTEGER CHECK (changes_count >= 0),
    error TEXT
);
CREATE INDEX IF NOT EXISTS ix_registry_snapshots_source ON probashi_shield.registry_snapshots (source, id DESC);
CREATE TABLE IF NOT EXISTS probashi_shield.registry_licences (
    licence_no TEXT PRIMARY KEY CHECK (licence_no ~ '^RL[0-9]+$'),
    name TEXT NOT NULL,
    status TEXT NOT NULL,
    valid_until DATE,
    first_seen_snapshot_id BIGINT NOT NULL REFERENCES probashi_shield.registry_snapshots (id),
    last_seen_snapshot_id BIGINT NOT NULL REFERENCES probashi_shield.registry_snapshots (id)
);
CREATE TABLE IF NOT EXISTS probashi_shield.registry_licence_changes (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    snapshot_id BIGINT NOT NULL REFERENCES probashi_shield.registry_snapshots (id),
    licence_no TEXT NOT NULL,
    change TEXT NOT NULL CHECK (change IN ('added', 'changed', 'removed')),
    from_status TEXT,
    to_status TEXT,
    from_valid_until DATE,
    to_valid_until DATE
);
CREATE INDEX IF NOT EXISTS ix_registry_licence_changes_licence
    ON probashi_shield.registry_licence_changes (licence_no, id DESC);

-- Checks made without signing in: one total per day, kind and outcome. Nothing here can identify a person.
CREATE TABLE IF NOT EXISTS probashi_shield.public_check_counts (
    day DATE NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('scam', 'licence')),
    outcome TEXT NOT NULL CHECK (outcome IN ('high', 'medium', 'low', 'verified', 'not_verified', 'not_listed')),
    checks BIGINT NOT NULL DEFAULT 0 CHECK (checks >= 0),
    PRIMARY KEY (day, kind, outcome)
);

-- The app was renamed ShottiKina on Dec 14, 2026: seeded rule sources that name it follow. Idempotent.
UPDATE probashi_shield.corridors SET rule_source = replace(rule_source, 'ProbashiShield proposal', 'ShottiKina proposal')
    WHERE rule_source LIKE '%ProbashiShield proposal%';

-- Supabase exposes tables to its Data API through the anon and authenticated roles. This schema is
-- private to the API, so make sure neither role can reach it even if a grant was added by hand.
DO $$
DECLARE
    api_role TEXT;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
            EXECUTE format('REVOKE ALL ON SCHEMA probashi_shield FROM %I', api_role);
            EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA probashi_shield FROM %I', api_role);
            EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA probashi_shield FROM %I', api_role);
        END IF;
    END LOOP;
END;
$$;

-- The audit log is append-only. Rows can be inserted and read, never changed or removed, with two narrow
-- exceptions: deleting a user nulls their id in old entries (the ON DELETE SET NULL foreign key, which runs
-- inside a referential trigger), and the synthetic demo reset may truncate the table after opting in with
-- SET LOCAL probashi_shield.allow_audit_reset = 'on'. A database owner or superuser can still drop the
-- trigger; running the API as the probashi_app role below removes that ability from the application.
CREATE OR REPLACE FUNCTION probashi_shield.audit_logs_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'TRUNCATE' THEN
        IF current_setting('probashi_shield.allow_audit_reset', true) = 'on' THEN
            RETURN NULL;
        END IF;
    ELSIF TG_OP = 'UPDATE' AND pg_trigger_depth() > 1
        AND NEW.id = OLD.id AND NEW.action = OLD.action AND NEW.entity_type = OLD.entity_type
        AND NEW.entity_id = OLD.entity_id AND NEW.created_at = OLD.created_at
        AND NEW.details IS NOT DISTINCT FROM OLD.details
        AND (NEW.actor_id IS NOT DISTINCT FROM OLD.actor_id OR NEW.actor_id IS NULL)
        AND (NEW.target_user_id IS NOT DISTINCT FROM OLD.target_user_id OR NEW.target_user_id IS NULL) THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'probashi_shield.audit_logs is append-only (% refused)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;

DROP TRIGGER IF EXISTS audit_logs_append_only_rows ON probashi_shield.audit_logs;
CREATE TRIGGER audit_logs_append_only_rows BEFORE UPDATE OR DELETE ON probashi_shield.audit_logs
    FOR EACH ROW EXECUTE FUNCTION probashi_shield.audit_logs_append_only();
DROP TRIGGER IF EXISTS audit_logs_append_only_truncate ON probashi_shield.audit_logs;
CREATE TRIGGER audit_logs_append_only_truncate BEFORE TRUNCATE ON probashi_shield.audit_logs
    FOR EACH STATEMENT EXECUTE FUNCTION probashi_shield.audit_logs_append_only();

-- Least-privilege application role. When an operator has created a login role named probashi_app, every
-- migration keeps its grants in step: rows only (no DDL, no TRUNCATE), and insert and read only on the
-- audit log. Migrations themselves keep running as the schema owner. Nothing happens if the role is absent.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'probashi_app') THEN
        REVOKE ALL ON SCHEMA probashi_shield FROM probashi_app;
        REVOKE ALL ON ALL TABLES IN SCHEMA probashi_shield FROM probashi_app;
        REVOKE ALL ON ALL SEQUENCES IN SCHEMA probashi_shield FROM probashi_app;
        GRANT USAGE ON SCHEMA probashi_shield TO probashi_app;
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA probashi_shield TO probashi_app;
        REVOKE UPDATE, DELETE ON probashi_shield.audit_logs FROM probashi_app;
        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA probashi_shield TO probashi_app;
        REVOKE ALL ON probashi_shield.schema_migrations FROM probashi_app;
    END IF;
END;
$$;
