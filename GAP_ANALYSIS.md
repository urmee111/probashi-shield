# ProbashiShield — Gap Analysis

**Date:** December 10, 2026 · **Baseline:** original Bangla proposal (`ProbashiShield_Proposal_BN.pdf`, November 23, 2026) vs. the `feat/safety-enhancements` working tree (`caec092` plus uncommitted Copilot changes). The evidence for every row is in [AUDIT_REPORT.md](AUDIT_REPORT.md), and the remediation is in [FIX_PLAN.md](FIX_PLAN.md).

**Legend.** ✅ verified to work · 🟡 works but untested or partial · 🔴 missing or incorrect · ⛔ blocked by an external dependency. *Origin* records who last shaped the behaviour: **Nov** (original build), **Codex** (committed December work), **Copilot** (uncommitted).

## Status after remediation (added after the audit)

The analysis below is the gap analysis as written for the audited tree. On branch `fix/security-and-proposal-completion` the rows that were 🔴 or 🟡 now stand as follows. Nothing has been deployed.

| Proposal § | Requirement | Now | Evidence |
|---|---|---|---|
| 3ক | Agency name vs. licence; employer and job title consistency | ✅ Compared, with name normalization so spelling variants are not flagged as fraud | `forensicsComparisons.test.js` |
| 3গ | Deadline tracking for each stage | ✅ Target dates are separate from validity, with overdue alerts and no rollback | Unit and integration tests |
| 3গ | Notify worker, nominee and caseworker | ✅ In-app for all three (caseworker inbox); no email or SMS (⛔ needs a paid service) | Integration and browser tests |
| 3ঘ | Admin review with evidence | ✅ | Integration test; browser step 14 |
| 3ঘ / 8 | Agencies never see unmoderated allegations | ✅ Aggregates only | Integration test; browser step 13 |
| 4 | Agency role onboarding | ✅ Admin-reviewed representation, audited, with disputes and corrections | Integration test |
| 5 M01 | End-to-end flow | ✅ Playwright covers the 14-step demo (desktop English light, mobile Bangla dark) | `client/e2e/demo.spec.js` |
| 5 M02 | Full CRUD | 🟡 Unchanged: no profile edit, account deletion or journey deletion (FIX_PLAN P3-8) | — |
| 5 M03 | Row-level security, session security | Sessions ✅ (revalidation, sign-out revocation). RLS 🔴 **not provided**: the ineffective policies were removed, and a row-only database role is offered instead, which is not tenant isolation | Migration and integration tests |
| 5 M05 | Search, filter, sort, overcharge aggregation | ✅ Tested; `risk_score` is still unpopulated (P3-6) | Integration test |
| 5 M06 | Duplicate documents | ✅ Tested | Integration test |
| 5 M07 | Mobile, BN/EN, keyboard | 🟡 Browser tests cover mobile Bangla, the dark theme and the keyboard skip link. axe reports no violations and now gates the suite. No manual screen-reader audit has been done | Browser test |
| 5 M08 | Live deployment | 🔴 Unchanged until the owner acts: the November build and its public administrator are still live | DEPLOYMENT_RUNBOOK.md |
| 6 | Audit log integrity | ✅ Append-only trigger; the app role cannot modify it | Migration test |
| 7 | Journey only with a verified agency | ✅ | Integration test |

---

## 1. Proposal requirement → verified state

| Proposal § | Requirement | Verified implementation | Gap | State | Origin |
|---|---|---|---|---|---|
| 3ক | Extract employer, licence, salary, fee, destination and job title from photos | Gemini with a JSON schema after worker consent; manual entry | The live Gemini path has never been exercised by a test | 🟡 | Nov, Codex |
| 3ক | Cross-document mismatch detection | Licence, destination, salary and missing salary clause | **Agency name vs. licence and employer consistency are not checked** | 🟡 | Nov, Codex |
| 3ক | Don't guess on unclear images; ask the worker to confirm | All AI extractions require confirmation; unconfirmed documents excluded | The confirm endpoint has no database-backed test | 🟡 | Nov |
| 3খ | Green/Amber/Red against the cap, with rule, source and effective date | Integer-cent bands; source and date displayed | Values are labelled fixtures, not official sources | ✅ logic · ⛔ data | Nov, Codex |
| 3খ | Conditions (country, salary, maximum fee); explain the conflict and the minimal change | Minimal conflict cores and Pareto relaxations | Agency × corridor pairing is not based on accreditation | ✅ | Nov |
| 3খ | The LLM reads and explains; rules decide | Deterministic verdicts and replies | — | ✅ | Nov, Codex |
| 3গ | Seven ordered stages with status tracking | Generated stage order; prerequisites enforced | Every stage is self-attested by the worker | ✅ / 🟡 | Nov |
| 3গ | **Deadline** tracking for each stage | Copilot's editor writes the validity expiry | **Wrong field; enables clearance bypass; overdue steps never detected** | 🔴 | Copilot (UI), Codex (engine) |
| 3গ | A failed middle step reopens dependants, blocks flight-ready, suspends the next payment | Engine, sweep and milestone reconciliation | Bypassable through the expiry edit | ✅ mechanism | Nov, Codex |
| 3গ | Notify worker, nominee **and caseworker** | In-app alert, nominee flag, complaint-timeline row | No delivery channel; caseworker only notified through an assigned complaint; caseworker path untested | 🟡 | Codex, Copilot |
| 3ঘ | Cluster reports by agency, visa and pattern; admin review; audit every step | Exact grouping, moderation, audit events | **The admin UI no longer shows evidence** | ✅ API · 🔴 UI | Codex, Copilot |
| 3ঘ / 8 | Show only "under verification" or a risk indicator; never call anyone a fraud | Threshold: ≥2 reporters, ≥2 file hashes and corroboration | **The agency role sees unmoderated allegations** | ✅ public · 🔴 agency | Codex, Copilot |
| 4 | Five roles | Worker, nominee, caseworker, admin | **Agency: no onboarding or verification flow; leaks data** | 🟡 | Codex, Copilot |
| 4 | A worker sees only their own data; edits to others' records are blocked | 403 with logging; scoped 404s | — | ✅ | Nov, Codex |
| 5 M01 | Five connected modules; upload → result → journey → complaint | All present and linked | No automated end-to-end test | 🟡 | Nov, Codex |
| 5 M02 | Relational database with full CRUD | All entities and foreign keys | No profile edit, account deletion or journey deletion | 🟡 | Nov, Codex |
| 5 M03 | Five roles, **row-level security**, session security | API authorization works | **Migration broken; RLS ineffective and spoofable** | 🔴 | Copilot |
| 5 M04 | Cost and eligibility rules, state transitions, multi-condition risk score | Present | Risk model trained on synthetic profiles | ✅ | Nov |
| 5 M05 | Agency search, filter and sort; corridor overcharge aggregation | Present | No tests; `risk_score` sort uses a column that is never populated | 🟡 | Nov |
| 5 M06 | Validation, duplicate documents and reports, LLM fallback | Present | Duplicate document detection is not directly tested | 🟡 | Nov, Codex |
| 5 M07 | Mobile-first, BN/EN, keyboard navigation | 447 keys in each language; skip link | No accessibility or device testing | 🟡 | Nov, Codex |
| 5 M08 | Live deployment, README, architecture note, no secrets | Docs present; no secrets in history | **The live site is the November build with a public admin account**; the December build is not deployed | 🔴 | Nov |
| 6 | A03 extra: audit log; cannot open others' cases | Present and tested | The audit log can be edited by the database owner | ✅ | Codex |
| 7 | Three-minute demo story | Reproducible (5.70× Red, licence mismatch, rollback, 403) | A journey can start with a flagged agency, although the proposal says "verified" | 🟡 | Nov |
| 8 | Configurable caps with government source and effective date | Admin-editable and audited | Sources are not official | ⛔ | Nov |
| 8 | Seeded registry and synthetic data, clearly disclosed | Footer, directory hint, assistant | — | ✅ | Nov, Codex |

## 2. Incorrect implementations

| Item | Expected | Actual | Files |
|---|---|---|---|
| Stage deadlines | A separate "due by" date that raises an overdue alert | Overwrites clearance validity; can extend Medical and Police clearances to 2099 | `server/services/journeyEngine.js:129, 139`, `client/src/components/journey/JourneyStepper.jsx:76-87` |
| RLS | Database-enforced isolation per worker | Bypassed by the API's superuser connection; context never set; any session can self-elevate; key tables uncovered | `server/db/safety.sql:16-98` |
| Migration ordering | Applies cleanly to fresh and existing databases | Fails with `42P01` before creating tables | `server/db/safety.sql` |
| Agency report view | Aggregated, corroborated information only, or a moderated right of reply | Raw narratives of pending and dismissed reports | `server/routes/risk.js:21-34` |
| Risk-ledger evidence UI | Admins and reporters see attached files | Attachments forced to `[]` for every role | `client/src/pages/RiskPage.jsx:125` |
| Agency page copy | Agency-specific description | Shows the admin's "Review evidence before publishing" text | `client/src/pages/RiskPage.jsx:115` |
| Documentation | One consistent status | README says the alerts and deadline editor "remain open"; PROGRESS says they are done; README test counts can no longer be reproduced | `README.md:97, 120`, `PROGRESS.md:9-14` |

## 3. Implemented but untested behaviour

- Caseworker rollback alerts (`journeys.js:142-166`). Verified only by this audit's probe.
- The agency role, both authentication (`auth.js:47-55`) and the report view.
- The document confirm and correct endpoint against a real database.
- Duplicate document upload (binary and manual hash).
- Directory search, filter and sort, and the corridor and admin aggregation queries.
- The live Gemini extraction, timeout and model fallback.
- Migration upgrade from the *production* (November) schema to the December schema.
- Concurrency of step PATCH vs. sweep, which is logically safe under `FOR UPDATE` but has no test.
- Any frontend behaviour: there are no component, E2E, accessibility or visual tests.
- Bangla and Banglish assistant replies beyond one fee case.

## 4. Missing functionality (proposal or stated scope)

| Missing | Proposal basis |
|---|---|
| Overdue detection for pending-stage deadlines | §3গ "deadline … tracking" |
| Agency verification tied to directory or registry status | §3গ stage 1; §7.4 "verified agency" |
| Agency account onboarding, representation verification and dispute workflow | §4 agency role |
| Effective database-level isolation (or an honest decision to rely on the API) | M03 |
| Notification delivery outside the app (email or SMS), at least for nominees and caseworkers | §3গ "জানায়" (notifies) |
| Agency name vs. licence and employer cross-checks | §3ক example |
| Full CRUD on user-owned entities (profile edit, account and data deletion) | M02 |
| An up-to-date public deployment | M08 |

## 5. External dependencies

| Dependency | Blocks |
|---|---|
| Official BMET / RAIMS / OEP / BOESL licence registry and corridor fee orders | Real fee verdicts, licence status, GovSync |
| Gemini API key and quota | Automatic extraction (the manual path works without it) |
| Email or SMS provider | Out-of-app notifications |
| Malware-scanning service | Safe acceptance of real evidence files |
| Legal and privacy review (retention, defamation, agency right of reply) | Public launch with real reports |
| Render paid plan or an external scheduler | Sweep reliability while the instance would otherwise sleep |
| GenHacks rules on pre-existing projects | Submission eligibility |

## 6. Previous agents' claims reconciled

| Claim | Source | Verified? |
|---|---|---|
| 54 tests pass with PostgreSQL | Codex (`README.md:97`) | ✅ at `caec092` (integration 5/5); 🔴 on the current working tree |
| Chromium smoke of the production bundle | Codex (`README.md:100`) | Not re-verified; no browser was run |
| Caseworker alerts implemented | Copilot | 🟡 timeline row only |
| Deadline editing for seven stages | Copilot | 🔴 wrong semantics |
| Verified agency role | Copilot | 🟡 role exists; no verification; leaks data |
| Defensive RLS | Copilot | 🔴 broken and ineffective |
| 50 pass / 1 skipped | Copilot | ✅ reproduced; the skipped suite fails |
| Production untouched | Copilot | Consistent with the live CORS behaviour |
| HANDOVER.md | Expected | 🔴 absent |
