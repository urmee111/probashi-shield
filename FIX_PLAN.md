# ProbashiShield — Prioritized Fix Plan

**Date:** December 10, 2026 · Findings: [AUDIT_REPORT.md](AUDIT_REPORT.md) · Gaps: [GAP_ANALYSIS.md](GAP_ANALYSIS.md)

**Status: approved on December 10, 2026, and in progress on branch `fix/security-and-proposal-completion`.** Decisions: P0-3 Option A; production operations (P0-2) are performed by the owner. The table below is updated after each verified group of changes.

## Remediation status

| ID | Status | Evidence |
|---|---|---|
| P0-1 | Done | `safety.sql` creates every table before anything references it. `migration.integration.test.js` passes fresh install, the November production schema upgrade (records preserved, final structure identical to a fresh install), a second run with no changes, and rollback of a failed run. The same test fails on commit 52bb76a's `safety.sql`. |
| P0-2 | **Owner action pending** | Step-by-step instructions in [DEPLOYMENT_RUNBOOK.md](DEPLOYMENT_RUNBOOK.md) Part 1. Development-branch safeguards done: any `@demo.com` account is refused privileged roles, and a privileged account with the published password cannot sign in (integration-tested). Production not touched. |
| P0-3 | Done (Option A) | All row-level security policies removed, and removed from databases where 52bb76a applied them. `anon` and `authenticated` (Supabase Data API) are revoked from the schema; tested with `SET ROLE`. No database-level tenant isolation is claimed. |
| P0-4 | Done | New `journey_steps.due_at` (worker target date) is separate from `expires_at` (validity). Every pass starts the rule-based validity; workers may only shorten it; stored values past the rule are clamped at evaluation and by the sweep; administrator exceptions need a 10–500 character reason, are capped at 365 days and are audited as `CLEARANCE_VALIDITY_OVERRIDDEN`. Overdue open stages raise one `STEP_OVERDUE` per target date (and a nominee alert) without rollback or freeze, including from the sweep. Unit tests cover all eight bypass routes; the HTTP/PostgreSQL test covers them end to end. Earlier "deadlines" stored in `expires_at` are migrated to `due_at`. |
| P0-5 | Done | Agency accounts get only published aggregate counts for their own agency; evidence restored for workers and admins. Integration test with a name and phone number in a pending narrative. |
| P0-7 | Runbook written; not executed | [DEPLOYMENT_RUNBOOK.md](DEPLOYMENT_RUNBOOK.md) Part 2: backup, staging restore, migration, staging API and client, smoke test, production order, rollback. Verified locally: the November API (`648749b`) works on a database migrated by this branch, so the migration can go first. |
| P1-2 | Done | `caseworker_notifications` inbox (`GET/PATCH /complaints/notifications`, read-all) for the caseworker assigned to each of the worker's **open** complaints. One notification per transition, keyed on the journey's own audit event with a unique constraint; resolved, rejected, unassigned and reassigned cases receive nothing. Details name stages only; caseworkers still cannot open the journey. Integration test covers sweep and request paths, dedupe, read state, cross-caseworker 404 and reassignment. |
| P1-3 | Done | Only a directory-`verified` agency can start a journey (flagged and revoked get 422 `agencyNotVerified`). Stage 1 is passed by the registry check at creation and by `POST /journeys/:id/agency-check`; workers and admins get 409 for a manual pass. The lookup is isolated in `services/agencyRegistry.js`, and every result and audit entry says `source: demo_directory, official: false` (the GovSync seam). Automatic rollback when a licence status changes is deliberately left to the GovSync phase. Unit and integration tests. |
| P1-4 | Done | New comparisons: agency name against the registry entry for the quoted licence (`AGENCY_NAME_MISMATCH`), employer and job title across documents, and offered salary against the corridor's synthetic range. `services/nameMatch.js` normalises case, punctuation, Bangla digits, plurals and legal-form words, and separates `same`, `variant` (spelling or transliteration), `incomparable` (different scripts) and `different`. Only `different` is a warning; the others are "please confirm" review items, never fraud. Each finding has a severity, and the UI and both languages say a review item is not proof. 6 unit tests. |
| P1-5 | Done in the app; docs in P1-7 | "Fraud probability"/"ML score" → "Illustrative risk score · synthetic model", shown out of 100, not as a percentage; explanation says it is not a probability and does not decide the verdict. The assistant is "Probashi Sahayak, a source-based assistant" (it never calls an LLM). The directory says synthetic agencies and seeded rules, not an official register. Forensics says Gemini reads fields only with consent. English and Bangla. The API field `fraudProbability` keeps its name for compatibility. |
| P1-1 | Done | Agency representation is a request from a separate, record-free account (`POST /api/agency-accounts/request`), reviewed by an administrator who must record how the person was confirmed (licence document, registered phone or email, in person) and cannot decide their own account. Approve, reject and revoke are audited; revoke ends the agency session immediately and returns the account to a standard role. `ck_agency_accounts_status` keeps `verified` equal to `status = 'approved'` in the database. Approved agencies see only their published aggregate patterns and can file dispute or correction requests (5 a day) that administrators answer. UI on Profile, Risk and Admin pages, labelled as a ProbashiShield decision and not a government verification. Integration test covers the full workflow and the refusals. |
| P2-1 (part) | Done | Every token, for every role, is now checked against the current account on each request, so a role change, email change or deleted account ends the old session at once. Regression tests in `security.test.js` and the representation integration test. Token revocation on password change or logout is still outstanding (see P2). |
| P1-6 | Code done; hop count needs staging check | Failed sign-ins lock one account from one address after 10 attempts (the owner can still sign in elsewhere) and one account from all addresses after 100. Registration allows 12 an hour per address and 300 an hour in total. The API warns at start-up in production when `TRUST_PROXY_HOPS` is unset. `test/rateLimit.test.js` covers separate buckets, both ceilings, and a forged `X-Forwarded-For` without a trusted hop. Render's real hop count can only be confirmed on staging ([DEPLOYMENT_RUNBOOK.md](DEPLOYMENT_RUNBOOK.md)). |
| P1-8 | Done | New integration subtest covers: directory search by name or licence (case-insensitive, wildcards literal), status filter, name and risk sorts with null placement, and parameter validation; corridor country, fee and salary filters with stats; duplicate documents (typed fields regardless of key order, and files) refused per worker only; and `overchargeByCountry` averages and maxima over numeric values only. Complaints, invitation consent and revocation, and payment milestones were already covered by their own subtests. |
| P2-6 | Done | A trigger makes `audit_logs` append-only: UPDATE, DELETE and TRUNCATE are refused. The only exceptions are the user-deletion foreign-key cascade, which nulls the id and keeps the entry, and the disposable demo reset's explicit `SET LOCAL` opt-in. The demo reset also now clears `caseworker_notifications` and `agency_requests`; without that it would have failed on the P1-2 foreign key. A database owner can still drop the trigger, so it is not tamper-proof against the owner. |
| P0-3 follow-up: least privilege | Done locally; staging check pending | When a `probashi_app` login role exists, every migration grants it row access only: no DDL or TRUNCATE, and insert and read only on `audit_logs`. The full HTTP integration suite now runs as that role, and the migration test checks each refusal. Operator steps are in [DEPLOYMENT_RUNBOOK.md](DEPLOYMENT_RUNBOOK.md) §2.5a; not yet tried with Supabase's pooler. This is not row-level security or tenant isolation. |
| P2-9 | Done | Viewing a complaint or downloading its evidence no longer takes `FOR UPDATE`. A regression test holds the row lock in another transaction and requires both reads to return. |
| P2-12 | Done | `shadcn` moved to `devDependencies` (the client only imports its CSS at build time) and `npm audit fix` updated `cross-spawn` and `minimatch`. `npm audit` reports 0 vulnerabilities for the client, including development packages, and for the server. The build passes. |
| P2-3 | Done | Every request re-checks the token against the account (role, email, existence), as recorded earlier. In addition, `POST /auth/logout` revokes that one token through a `jti` denylist (`revoked_tokens`, purged after expiry), so other people sharing a demo account stay signed in. Raising `users.session_version` ends every session of one account. The client revokes on sign-out and on demo account switching. An explicit `Authorization` header is never overwritten by the stored token. Integration and unit tests cover all of this. Tokens from the November build carry no `jti` and expire within the hour. |
| P2-4 | Entry point done; scheduler needs an external (paid) service | `npm run sweep` runs one sweep and exits, for a cron scheduler. The in-process sweep still runs at start-up and on its timer. Scheduling it while the web service sleeps needs a Render cron job or similar, which is billed separately ([DEPLOYMENT_RUNBOOK.md](DEPLOYMENT_RUNBOOK.md) §2.8). |
| P2-8 | Partly done | A rollback found while someone reads a journey is now recorded as a system action (actor null, trigger `auto_evaluation`), like the sweep, rather than under the nominee or administrator who opened the page; integration test added. Reads still persist a lapse they discover. This is deliberate while the sweep cannot be guaranteed to run (P2-4), so a lapse is never shown without being recorded and alerted. `GET /journeys/:id/payments` likewise reconciles milestones. Making reads view-only should follow a scheduled sweep. |
| P2-10 | Partly done | Each migration records its file name and content hash in `schema_migrations` (first and last applied), so an operator can confirm which schema a database has (runbook §2.4). The migration files remain idempotent and re-run in full. Numbered migrations and retiring `migrateMysql.js`/`mysql2` were not done; the MySQL import has not been confirmed as retired. |
| P2-1 | Done | `client/e2e/demo.spec.js` runs the 14-step proposal demo against the real API (as `probashi_app`) and a disposable database, on desktop in English with the light theme and on a mobile viewport in Bangla with the dark theme. Both pass. It also checks a wrong-password error, client-side form validation, the keyboard skip link, the cross-user 403, and that the agency's page and API responses contain no confidential narrative. A CI job is added. |
| P2-2 | Automated checks done; manual audit pending | axe (WCAG 2 A/AA) runs on 11 pages in each project and reports no violations. Serious or critical violations now fail the suite. The fixes: dark-theme text and solid-fill shades for green and terracotta, stronger faint text, darker gold text on light backgrounds, and darker toast colours. The scan waits for entrance animations to finish, so text is not measured mid-fade. A manual screen-reader and real-device check is still needed. |
| P0-6 | Done locally | `.github/workflows/test.yml` runs the suite with a disposable `postgres:16` service, `REQUIRE_DB_TESTS=true`, and fails if any test is skipped. Not yet observed on GitHub: pushing needs approval. |

**Effort:** S = under 2 h · M = half a day · L = 1–2 days · XL = more than 2 days.

**Ground rules for every task.** Work on a branch made from `feat/safety-enhancements`, and commit Copilot's current work first as a separate commit so its history is preserved. Do not touch production until P0-2 and P0-7 are done. Every task must leave `npm test` **with** `SAFETY_TEST_DATABASE_URL` set and passing.

---

## P0 — Critical security and data-integrity blockers

### P0-1 Repair the migration order in `safety.sql` (F-01)
- **Description.** Move the `agency_accounts` table to just after the role constraint. Move every `ENABLE ROW LEVEL SECURITY` statement and the policy `DO $$` block to **after** the `CREATE TABLE` statements for `risk_reports`, `complaints`, `safety_evidence`, `journey_consents` and `payment_milestones`, or delete them, depending on the P0-3 decision.
- **Reason.** `db:init` fails on every database that lacks the new tables, including production.
- **Files.** `server/db/safety.sql`
- **Dependencies.** Decide P0-3 first, or keep the block and move it.
- **Acceptance criteria.** `npm run db:init -- --schema-only` succeeds (1) on an empty database, (2) on a database restored from the **production November schema**, and (3) when run a second time (idempotent).
- **Effort.** S
- **Validation.** Integration suite 5/5 on a fresh `probashi_shield_test`. Add a test that applies `schema.sql` and `safety.sql` twice.

### P0-2 Close the live demo-admin exposure (F-02) — operational, no deploy needed
- **Description.** In the production Supabase database, delete or disable `admin@demo.com` (change its role to `worker` or reset the password to a long random value), and the same for `caseworker@demo.com` if it exists. Rotate `JWT_SECRET` on Render so that issued tokens stop working. Remove the credentials table from the public README on `main`. Review `audit_logs` for `CORRIDOR_RULE_UPDATED` and `DOCUMENT_DELETED` entries by that account, and restore any tampered corridor values.
- **Reason.** A public admin account can change fee caps and delete worker data on the live site.
- **Files.** Production database (manual), Render environment, `README.md` on `main`.
- **Dependencies.** None. Can be done today.
- **Acceptance criteria.** Logging in with the published credentials fails. Old tokens get 401. Corridor values match the seeds or a documented edit.
- **Effort.** S
- **Validation.** One login attempt with the old credentials returns 401. A `SELECT` on corridors and the audit log matches expectations.

### P0-3 Decide and correct the RLS approach (F-05)
- **Description.** Pick one option.
  - **Option A (recommended for now).** Remove the policies, keep RLS out of the claims, and document that the API is the isolation boundary. Keep `REVOKE ALL ON SCHEMA … FROM PUBLIC` and keep the schema out of the Supabase Data API.
  - **Option B.** Implement RLS properly:
    1. Create a dedicated `probashi_app` role with `NOSUPERUSER NOBYPASSRLS` that does not own the tables.
    2. `FORCE ROW LEVEL SECURITY` on every tenant table, including `users`, `audit_logs`, `journey_consents`, `payment_milestones` and `audit_checks`.
    3. Pass identity through `SET LOCAL app.user_id/app.role` inside `inTransaction` for **every** request. Never use session-level `set_config` on pooled connections.
    4. Make the context unforgeable: either a `SECURITY DEFINER` function that verifies a signed claim, or accept that RLS only defends against application bugs, not hostile SQL.
    5. Give the sweep and the migrations a separate `BYPASSRLS` service role.
- **Reason.** The policies currently give false assurance, and any session can elevate itself.
- **Files.** `server/db/safety.sql`, `server/db/pool.js`, `server/db/transaction.js`, every route that uses `pool.query` directly (Option B), README, PROGRESS.
- **Dependencies.** P0-1.
- **Acceptance criteria.** Option A: no policies remain and the docs state the API boundary. Option B: an automated test under the app role shows (1) worker A sees 0 of worker B's rows in every tenant table, (2) `SET app.role='admin'` from the app role does **not** elevate, (3) a pooled connection reused after a request carries no identity, and (4) the full integration suite passes under the app role.
- **Effort.** A: S · B: XL
- **Validation.** Option B needs the tenant-role test from AUDIT_REPORT §6, turned into a committed test.

### P0-4 Separate stage deadlines from clearance validity (F-03)
- **Description.**
  - Add `journey_steps.due_at` (the worker-editable target date) and keep `expires_at` for validity only.
  - Workers may set `due_at`. `expires_at` for medical and police clearances is derived from `completed_at` plus the rule, or from a document-backed date that is capped at the rule maximum. Workers may not set it in the future beyond that cap.
  - Admin overrides must give a reason and are audited.
  - Add overdue detection: a pending step past its `due_at` produces an `OVERDUE` alert to the worker and nominee, without rolling back.
  - Fix the comment at `journeyEngine.js:137-138`. Rewrite `journeyEngine.test.js:90, 102` so they assert the **rejection** of a validity extension.
  - Change the UI label and the PATCH payload to `dueAt`, and save on blur or with a button instead of on every change.
- **Reason.** The A07 guarantee and the payment freeze can currently be defeated.
- **Files.** `server/services/journeyEngine.js`, `server/routes/journeys.js`, `server/db/safety.sql` (additive column), `client/src/components/journey/JourneyStepper.jsx`, `client/src/pages/JourneyPage.jsx`, i18n, tests.
- **Dependencies.** P0-1.
- **Acceptance criteria.** Every row of the probe table in AUDIT_REPORT §5 C now returns 400 or 409, or keeps the rule-derived expiry. An overdue pending step creates exactly one alert. Existing rollback tests still pass.
- **Effort.** M
- **Validation.** Unit tests for each bypass vector. An integration test of overdue detection, including through the sweep.

### P0-5 Remove the agency narrative leak and the evidence UI regression (F-04, F-06)
- **Description.** Until a moderated right-of-reply design exists, either remove `agency` from `risk.js`, or limit its `GET /` to **corroborated** groups returned as aggregates only: agency, corridor, visa, pattern and count, with no narrative and no dates. Restore attachments for workers and admins in `RiskPage.jsx:125` by overriding only for `agency`. Give the agency view its own description text.
- **Reason.** Retaliation and defamation risk; admins currently can't review evidence.
- **Files.** `server/routes/risk.js`, `client/src/pages/RiskPage.jsx`, `client/src/i18n/safety.js`
- **Dependencies.** None.
- **Acceptance criteria.** A verified agency never receives the text or exact timestamp of any pending or dismissed report. A worker sees and can withdraw their own files. An admin can download evidence from the UI before corroborating.
- **Effort.** S–M
- **Validation.** Integration tests for agency scoping. A manual UI check of all three roles.

### P0-6 Make the PostgreSQL suite mandatory
- **Description.** Add a CI workflow (GitHub Actions with a `postgres` service) that sets `SAFETY_TEST_DATABASE_URL` and fails if any test is **skipped**. Add an upgrade test that loads the production-shaped schema (`git show 648749b:server/db/schema.sql`) before applying the new migration.
- **Reason.** The skipped suite hid F-01.
- **Files.** `.github/workflows/test.yml` (new), `server/test/*`
- **Dependencies.** P0-1.
- **Acceptance criteria.** CI fails on a deliberately broken migration and passes on `main`.
- **Effort.** M
- **Validation.** Push a branch and observe CI. **Pushing requires your approval.**

### P0-7 Safe deployment runbook
- **Description.** Back up the production database. Restore the backup to a staging Supabase project. Apply the fixed migration there. Deploy the API to a staging Render service with `CLIENT_ORIGINS`, `TRUST_PROXY_HOPS`, `DEMO_MODE=false` and a new `JWT_SECRET`. Run README §Migrate step 4. Only then apply the same steps to production, in this order: migration → API → client.
- **Reason.** The new API breaks journeys if the tables are missing, and the strict CORS breaks the frontend if `CLIENT_ORIGINS` is unset.
- **Files.** README (runbook), environment configuration.
- **Dependencies.** P0-1 to P0-6.
- **Acceptance criteria.** The staging smoke checklist passes, and there is a written rollback: restore the backup and redeploy `648749b`.
- **Effort.** M
- **Validation.** Recorded staging run.

---

## P1 — Missing core requirements, broken workflows, serious bugs

| ID | Task | Reason | Files | Depends | Acceptance criteria | Effort | Validation |
|---|---|---|---|---|---|---|---|
| P1-1 | Agency onboarding: an admin API and UI to create, verify and revoke `agency_accounts`, with a recorded representation proof (licence document and contact verification), audit events, and a dispute or correction request type | Proposal §4 role; currently direct SQL only | `server/routes/admin.js`, `server/db/safety.sql`, `client/src/pages/AdminPage.jsx` | P0-5 | Mapping lifecycle is audited; unverified accounts get 401 | L | Integration test |
| P1-2 | Caseworker notifications: a caseworker inbox (`GET /complaints/alerts`) of rollback alerts for open assigned cases only, with read state; skip resolved and rejected complaints; add an integration test | §3গ "notify caseworker"; currently a passive row, untested | `server/routes/journeys.js:142-166`, `server/routes/complaints.js`, `ComplaintsPage.jsx` | P0-1 | An alert appears once per transition; closed cases get none | M | Integration test of sweep → inbox |
| P1-3 | Agency verification stage: block journey creation for `flagged` agencies (or require an explicit acknowledgement), and derive stage 1 from directory status instead of a worker click | Proposal §7.4; F-07 | `server/routes/journeys.js:248-305`, `server/services/journeyEngine.js` | — | A flagged agency cannot reach `passed` on stage 1 | S–M | Unit and integration tests |
| P1-4 | Forensics: compare agency name against the registry licence; cross-check employer and job title; add the mismatch codes to the UI and i18n | §3ক example; F-10 | `server/services/forensicsEngine.js`, `AuditResultCard.jsx`, i18n | — | A receipt with a valid licence and the wrong name produces `AGENCY_NAME_MISMATCH` | M | Unit tests |
| P1-5 | Honest labelling: rename "Fraud probability" to "Illustrative risk score (synthetic model)"; rename "RAG assistant" to "source-based assistant" in UI and docs; add the model caveat next to the gauge | Responsible AI; F-11 | `client/src/i18n/en.js:131`, `bn.js`, `README.md`, `HACKATHON_SUBMISSION.md` | — | No user-facing "probability" claim remains | S | Text search |
| P1-6 | Rate-limit keys behind the proxy: confirm the `X-Forwarded-For` hop count on Render, set `TRUST_PROXY_HOPS`, and key login by account plus IP and registration by IP plus a captcha-free global ceiling | F-08 | `server/index.js`, `server/routes/auth.js`, Render environment | P0-7 | Two clients from different IPs don't share buckets | S | Staging test |
| P1-7 | Documentation reconciliation: fix `README.md:97, 120`; update PROGRESS from this audit; write `HANDOVER.md`; credit Copilot; retarget `HACKATHON_SUBMISSION.md` to GenHacks after checking its rules | F-09 | README, PROGRESS, HACKATHON_SUBMISSION, HANDOVER (new) | P0 items | Docs match verified behaviour; no unverifiable test counts | S | Review |
| P1-8 | Directory, aggregation and duplicate-document tests | M05 and M06 untested | `server/test/` | P0-6 | Search, filter, sort, `overchargeByCountry` and the duplicate 409 are covered | M | CI |
| P1-9 | Deploy the December revision to staging and record a new demo video | M08: the live site is the November build | Environment, docs | P0-7 | The public demo matches the docs | M | Manual walkthrough |

---

## P2 — Reliability, integration testing, accessibility, maintainability

| ID | Task | Files | Acceptance criteria | Effort |
|---|---|---|---|---|
| P2-1 | Browser end-to-end tests (Playwright) of the five-step proposal demo, including the cross-user 403, in English and Bangla, at 390 px and desktop | `client/` (new e2e) | Runs in CI against the staging API | L |
| P2-2 | Accessibility pass with axe: colour contrast in both themes, focus order on the stepper, labelled date input, error announcements | `client/src/**` | No serious axe violations on any page | M |
| P2-3 | Revalidate worker and nominee tokens against the database (or keep a short-lived denylist); add server-side logout | `server/middleware/auth.js` | A deleted or demoted user gets 401 on the next request | S |
| P2-4 | Move the sweep to a dedicated scheduler (Render cron or Supabase `pg_cron`) so it runs while the web instance sleeps | `server/index.js`, deployment config | Expiry rollback happens with the web process stopped | M |
| P2-5 | Evidence hardening: malware scanning (e.g. ClamAV sidecar), a retention policy with a scheduled purge, and object storage instead of `bytea` | `server/services/safetyRecords.js`, schema | Infected test file rejected; purge job tested | L |
| P2-6 | Make the audit log append-only in the database: revoke UPDATE and DELETE from the app role and add a trigger that rejects modification | `server/db/safety.sql` | UPDATE on `audit_logs` fails under the app role | S |
| P2-7 | Unify error helpers and authorization style (a single `requestError`; express the agency scope in the shared `scope` SQL) | `server/routes/*`, `server/services/safetyRecords.js` | One helper; no duplicated scope queries | M |
| P2-8 | Remove write side effects from GET routes; read-time evaluation becomes view-only and the sweep or PATCH persists | `server/routes/journeys.js:76-80, 307-340` | A GET never inserts audit rows | M |
| P2-9 | Replace the read lock in `GET /complaints/:tracking` with a plain `SELECT` | `server/routes/complaints.js:106-107` | Concurrent reads don't block | S |
| P2-10 | Introduce migration versioning (a `schema_migrations` table and numbered files); remove `migrateMysql.js` and `mysql2` once the MySQL import is retired | `server/db/` | Applied migrations are recorded and replayable | M |
| P2-11 | Fix lint warnings (purity in `JourneyStepper.jsx:45`; set-state-in-effect) | `client/src/**` | 0 lint warnings | S |
| P2-12 | Move `shadcn` to `devDependencies` and update `cross-spawn` and `minimatch` | `client/package.json` | `npm audit --omit=dev` is clean | S |

## P3 — Optional enhancements and optimisation

| ID | Task | Effort |
|---|---|---|
| P3-1 | Out-of-app notifications (email or SMS) for nominee and caseworker alerts, with opt-in | L |
| P3-2 | Show agency-corridor accreditation in pathways once a source exists; otherwise label the agency card "Directory-verified, corridor not checked" | S |
| P3-3 | Use the salary floor consistently in pathway feasibility, or show the range explicitly | S |
| P3-4 | Cache `reviewedSignals` (materialised view refreshed on review) | M |
| P3-5 | Semantic retrieval for the assistant over a cited government corpus, keeping numeric answers template-rendered (a GovSync prerequisite) | XL |
| P3-6 | Populate or remove `agencies.risk_score` and its sort option | S |
| P3-7 | Allow several job categories per country (drop the `country_code` uniqueness and key by corridor ID) | M |
| P3-8 | User data export and account deletion (M02 full CRUD; privacy) | M |

---

## Suggested sequence

1. **Today:** P0-2 (production exposure).
2. **Next:** P0-1 → P0-3 (Option A) → P0-5 → P0-4 → P0-6.
3. **Then:** P1-7, P1-3, P1-2, P1-4, P1-5 → P0-7 (staging deployment) → P1-9 (deploy and record the demo).
4. **After that:** P1-1, P1-6, P1-8, then P2 by risk, then P3.

Awaiting approval before any implementation.
