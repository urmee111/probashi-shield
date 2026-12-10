-- Additive migration. The legacy journeys.nominee_id column grants no access.
ALTER TABLE probashi_shield.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE probashi_shield.users ADD CONSTRAINT users_role_check
    CHECK (role IN ('worker', 'nominee', 'admin', 'caseworker', 'agency'));

CREATE TABLE IF NOT EXISTS probashi_shield.agency_accounts (
    user_id BIGINT PRIMARY KEY REFERENCES probashi_shield.users (id) ON DELETE CASCADE,
    agency_id BIGINT NOT NULL REFERENCES probashi_shield.agencies (id) ON DELETE CASCADE,
    verified BOOLEAN NOT NULL DEFAULT FALSE,
    verified_at TIMESTAMPTZ,
    verified_by BIGINT REFERENCES probashi_shield.users (id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (agency_id, user_id)
);

-- Defensive tenant isolation for direct database/Data API access. The application
-- remains responsible for authorization and sets app.user_id/app.role where a
-- tenant-scoped role is used. Staff and system roles retain explicit read scopes.
ALTER TABLE probashi_shield.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE probashi_shield.journeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE probashi_shield.journey_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE probashi_shield.risk_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE probashi_shield.complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE probashi_shield.safety_evidence ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    DROP POLICY IF EXISTS worker_documents ON probashi_shield.documents;
    CREATE POLICY worker_documents ON probashi_shield.documents
        FOR ALL USING (
            current_setting('app.role', true) IN ('admin', 'caseworker')
            OR worker_id = nullif(current_setting('app.user_id', true), '')::BIGINT
        );

    DROP POLICY IF EXISTS worker_journeys ON probashi_shield.journeys;
    CREATE POLICY worker_journeys ON probashi_shield.journeys
        FOR ALL USING (
            current_setting('app.role', true) = 'admin'
            OR worker_id = nullif(current_setting('app.user_id', true), '')::BIGINT
        );

    DROP POLICY IF EXISTS worker_journey_steps ON probashi_shield.journey_steps;
    CREATE POLICY worker_journey_steps ON probashi_shield.journey_steps
        FOR ALL USING (
            current_setting('app.role', true) = 'admin'
            OR EXISTS (
                SELECT 1 FROM probashi_shield.journeys j
                WHERE j.id = journey_id
                  AND j.worker_id = nullif(current_setting('app.user_id', true), '')::BIGINT
            )
        );

    DROP POLICY IF EXISTS worker_risk_reports ON probashi_shield.risk_reports;
    CREATE POLICY worker_risk_reports ON probashi_shield.risk_reports
        FOR ALL USING (
            current_setting('app.role', true) = 'admin'
            OR reporter_id = nullif(current_setting('app.user_id', true), '')::BIGINT
            OR (
                current_setting('app.role', true) = 'agency'
                AND EXISTS (
                    SELECT 1 FROM probashi_shield.agency_accounts aa
                    WHERE aa.agency_id = risk_reports.agency_id
                      AND aa.user_id = nullif(current_setting('app.user_id', true), '')::BIGINT
                      AND aa.verified = true
                )
            )
        );

    DROP POLICY IF EXISTS worker_complaints ON probashi_shield.complaints;
    CREATE POLICY worker_complaints ON probashi_shield.complaints
        FOR ALL USING (
            current_setting('app.role', true) = 'admin'
            OR worker_id = nullif(current_setting('app.user_id', true), '')::BIGINT
            OR (
                current_setting('app.role', true) = 'caseworker'
                AND assigned_to = nullif(current_setting('app.user_id', true), '')::BIGINT
            )
        );

    DROP POLICY IF EXISTS worker_evidence ON probashi_shield.safety_evidence;
    CREATE POLICY worker_evidence ON probashi_shield.safety_evidence
        FOR ALL USING (
            current_setting('app.role', true) = 'admin'
            OR (report_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM probashi_shield.risk_reports r
                WHERE r.id = report_id
                  AND r.reporter_id = nullif(current_setting('app.user_id', true), '')::BIGINT
            ))
            OR (complaint_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM probashi_shield.complaints c
                WHERE c.id = complaint_id
                  AND (
                    c.worker_id = nullif(current_setting('app.user_id', true), '')::BIGINT
                    OR c.assigned_to = nullif(current_setting('app.user_id', true), '')::BIGINT
                  )
            ))
        );
END $$;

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
