# ProbashiShield · Initial gap analysis and delivery record

Baseline `648749b` from November 27, 2026. The initial review used the source, tests, Git history, the [repository proposal summary](PROPOSAL.md), and the November documentation export. This record also incorporates the subsequently supplied Bangla proposal, `ProbashiShield_Proposal_BN.pdf`, a three-page discussion draft dated November 23, 2026. Its earlier event rubric, demo sequence, and proposed next steps describe the original plan. The SafeSpace request defines the December delivery scope.

## Continuation audit — December 10, 2026

| Gap | Classification | Current result |
| --- | --- | --- |
| Agency reporting, evidence, review and corroboration | Fully implemented and verified | Private reports, duplicate/spam limits, corroboration threshold, evidence withdrawal and audit events remain intact. |
| Complaint creation, assignment, timeline and evidence | Fully implemented and verified | Direct and audit-derived cases, status transitions, assigned caseworker scope, private evidence and downloads are implemented. |
| Direct rollback alerts for assigned caseworkers | Implemented and verified in code | Journey rollback/recovery creates a complaint timeline alert for each assigned caseworker. The HTTP/PostgreSQL integration suite should exercise this after migration. |
| Worker deadline editor for all seven stages | Implemented and verified by unit tests | The journey step UI accepts a date for every stage and the API records `expiresAt`; stage passing still enforces prerequisites and validity rules. |
| Verified agency role | Implemented but operationally pending verification | An `agency` JWT role and verified agency-account mapping are added. Admins must create and verify the mapping outside the public registration flow. Disputes/corrections need an independent agency authorization process. |
| Per-worker database RLS | Implemented as defensive migration, insufficiently runtime-tested | RLS policies cover worker-owned documents, journeys and steps, reports, complaints and evidence. They require a tenant-scoped database role/context and staging validation; the API server continues to enforce authorization independently. |

The live frontend and backend remain untouched by this branch. Apply the additive migration to a disposable/staging database before any production rollout.

| Area | Initial implementation verified in code | December delivery |
| --- | --- | --- |
| Agency risk | Synthetic directory labels and deterministic document checks. No worker reporting, report evidence or moderation queue. | Private reports, bounded attachments, transactional duplicate and spam limits, review reasons, audit events, deterministic grouping and reviewed indicators on three surfaces. |
| Complaints | Document audit stored findings. No tracking ID, case workflow, evidence management or caseworker role. | Direct and audit-derived complaints, caseworker assignment and access control, five statuses, responses, timeline, private evidence and downloadable summary. |
| Nominee privacy | A legacy link could authorize journey detail and personal document reads. Journey creation supplied a default demo nominee. | Explicit per-journey invitation and acceptance, scoped read-only projection, audited revocation, and removal of authorization based on the legacy link. |
| Payments and recovery | Working seven-stage engine and a scheduled rollback. One Boolean tracked the overall freeze. | One BDT milestone per stage, transactional eligibility, rollback invalidation, independent earlier milestones, reapproval and activity history. |
| Forensics and ML | Gemini and manual entry, hashes, fee checks and a synthetic model. The green band allowed 5% above the cap. A selected document could decide the destination despite conflicting evidence. | File signature and processing consent checks, worker review of extracted fields, exact green threshold, salary mismatch detection and withheld fee verdict on destination conflict. Model remains an explainable synthetic score. |
| Pathways | Deterministic ranking, conflict diagnosis and smallest relaxations. Agency candidates came from the fixture registry without corridor accreditation data. | Reviewed indicators beside agency and destination pairs, source labels and a direct journey handoff. No new agency accreditation claims. |
| Assistant | Retrieved local records and prompted Gemini. The numeric post-check could still accept unsupported claims. | Deterministic multilingual explanations based on retrieved records and sourced facts. Requests can degrade to fixed help when retrieval fails. |
| Access and deployment | JWT with role and ownership checks, single-instance login guard and security events. Open CORS, public demo admin, and API-level tenant boundaries. | Origin allowlist, staff role revalidation, retired shared staff credentials, opt-in synthetic accounts, request limits, actor redaction on report audit events and private evidence delivery. No per-worker database RLS or verified agency role. |
| UX and tests | Passport visual theme, language toggle, three deployed service tiers and 44 passing baseline tests. | Responsive Bangla and English workflows, evidence and consent feedback, 54 passing server tests and a native PostgreSQL and Chromium smoke of the production bundle. Deploy the new version after staging verification. |

## Reconciliation with the Bangla proposal

| Proposal reference | Verified delivery and remaining gap |
| --- | --- |
| Page 2, core features and connected modules | The agency risk ledger and complaint workflow were already part of the November design. Their implementation is December work. The ledger groups by agency, destination, visa category and fraud pattern. Pending reports stay private, and the directory publishes moderated indicators only after the corroboration threshold is met. |
| Page 2, journey recovery | The seven-stage engine revokes flight readiness and reevaluates simulated payments after rollback. Workers and consenting nominees receive in-app updates. Assigned caseworkers receive a complaint timeline alert. |
| Page 2, stage deadlines | All seven stages have status tracking and worker-facing date editing. Medical and police clearance retain default validity periods; explicit dates are accepted for all stages. |
| Page 2, five roles, row-level security, and CRUD | Worker, nominee, caseworker, admin and verified-mapping agency roles are represented. Defensive RLS migration is present but requires tenant-role staging validation. Workers can withdraw attachments. Reports and complaints retain history; record-wide deletion remains intentionally unavailable. |
| Pages 1 and 3, rule provenance and deployment boundaries | Fee checks show the configured source and effective date. The seeded values are historical or synthetic, and current official corridor data still needs verification. The draft specifies a seeded agency registry and synthetic demo data. The delivered demo follows those boundaries. |

## Implementation order

1. Build reporting, case management and nominee consent with reusable scope and storage controls.
2. Connect directory, audit, pathways and journey screens, then verify the three priority workflows over HTTP and PostgreSQL.
3. Add simulated payments under the journey row lock. Exercise unattended rollback and recovery.
4. Harden extraction, grounded answers, privileged sessions and demo setup. Verify tests, application build, hosting configuration and documentation.

## Where to review the change

| Component | Files |
| --- | --- |
| Migration and startup | [Safety migration](server/db/safety.sql), [schema runner](server/db/initDb.js), [API startup](server/index.js) |
| Worker reports | [Routes](server/routes/risk.js), [aggregation](server/services/agencyRisk.js), [evidence](server/services/safetyRecords.js), [reporting UI](client/src/pages/RiskPage.jsx) |
| Complaints | [Routes](server/routes/complaints.js), [worker and staff UI](client/src/pages/ComplaintsPage.jsx) |
| Consent | [Routes](server/routes/sharing.js), [journey controller](server/routes/journeys.js), [sharing UI](client/src/pages/SharingPage.jsx) |
| Simulated payments | [Eligibility and history](server/services/paymentMilestones.js), [journey UI](client/src/components/journey/PaymentMilestones.jsx) |
| Decision safety | [Forensics](server/services/forensicsEngine.js), [assistant](server/services/ragAssistant.js), [auth](server/middleware/auth.js), [rate limits](server/middleware/rateLimit.js) |
| Verification | [API integration](server/test/safety.integration.test.js), [decision tests](server/test/decisionSafety.test.js), [authorization](server/test/security.test.js) |

The company-facing agency role requires verification that a person represents the agency and an independent dispute/correction workflow. RLS still requires staging validation with a tenant-scoped database role because current API database access uses the API server identity. Public fixtures belong in a separate database. See [migration and deployment](README.md#migrate-and-deploy) and [data sources and limits](README.md#data-sources-and-limits).
