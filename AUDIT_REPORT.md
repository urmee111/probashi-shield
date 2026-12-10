# ProbashiShield — Independent Audit Report

**Audit date:** December 10, 2026 · **Branch audited:** `feat/safety-enhancements` at `caec092` plus uncommitted working-tree changes · **Deployed baseline:** `origin/main` at `648749b`

**Sources of truth:** the original Bangla proposal (`ProbashiShield_Proposal_BN.pdf`, 3 pages, dated November 23, 2026), `PROPOSAL.md`, `README.md`, `PROGRESS.md`, `HACKATHON_SUBMISSION.md`, Git history, all server and client source code, both SQL files, and every automated test.

**Method:** I read every server source file and the changed client files. I ran the existing test suites. I also ran new runtime probes against a **disposable PostgreSQL 19 cluster on 127.0.0.1**, created in a temporary folder and deleted after use. I did not modify any application source, apply migrations to Supabase, log in to production, push, merge or deploy. The working tree at the end of the audit was identical to the start, apart from the three new audit documents.

Companion documents: [GAP_ANALYSIS.md](GAP_ANALYSIS.md) and [FIX_PLAN.md](FIX_PLAN.md).

## Remediation status (added after the audit)

The report below is the audit as written. Each finding has since been addressed, or not, on branch `fix/security-and-proposal-completion` as follows. Nothing has been pushed, merged or deployed. Evidence for each item is in [FIX_PLAN.md](FIX_PLAN.md#remediation-status), and [HANDOVER.md](HANDOVER.md) has the overall summary.

| Finding | Status | Commit(s) |
|---|---|---|
| F-01 migration order | Fixed; fresh, November-upgrade, idempotency and rollback tests | `3351fc5` |
| F-02 live demo administrator | Code safeguards done. **The live November deployment still needs the owner's action** ([DEPLOYMENT_RUNBOOK.md](DEPLOYMENT_RUNBOOK.md) Part 1) | `d8f93e7`, `c68a3e5` |
| F-03 validity bypass | Fixed: target dates are a separate column; workers cannot extend validity; administrator override is audited | `704ed55` |
| F-04 agency narrative leak | Fixed: agencies get published aggregates only | `5b373be` |
| F-05 ineffective RLS | Policies removed and no RLS is claimed. A row-only `probashi_app` role is added and tested; it is not tenant isolation | `3351fc5`, `9556b23` |
| F-06 evidence hidden from reviewers | Fixed | `5b373be` |
| F-07 agency stage self-attested | Fixed: derived from the directory; flagged and revoked agencies cannot start a journey | `14cf3ea` |
| F-08 rate-limit keys behind proxy | Code fixed; Render's hop count must be confirmed on staging | `a1fc146` |
| F-09 contradictory documentation | Reconciled in this documentation pass | (docs commit) |
| F-10 forensics comparisons | Fixed: agency name, employer, job title and salary range | `35ca6ea` |
| F-11 "fraud probability" label | Fixed: illustrative score out of 100, not a probability | `484bb11` |
| F-12 passive caseworker alert | Fixed: inbox for open, assigned cases | `6398f6d` |
| F-13 pathway accreditation and salary | Open (FIX_PLAN P3-2, P3-3) | — |
| F-14 worker tokens not revalidated; no logout | Fixed: every token re-checked; sign-out revokes the token; per-account session version | `b64c824`, `d97a7b4` |
| F-15 `shadcn` in production dependencies | Fixed; `npm audit` clean | `3dff5b0` |
| F-16 evidence checks, scanning, retention | Open: needs a malware scanner and a retention policy (external service and legal input) | — |
| F-17 read lock on case view | Fixed, with a regression test | `9556b23` |
| F-18 reads write, attributed to the reader | Attribution fixed; reads still persist a lapse they find, by design until the sweep is scheduled | `2fdfc6c` |

---

## 1. Executive summary

The November baseline and Codex's seven December commits form a reasonably engineered system. It has deterministic fee and pathway rules, a working seven-stage rollback engine, transactional consent, complaint and reporting workflows, and a passing PostgreSQL integration suite. The core A02 and A07 behaviours in the proposal work at runtime.

The **uncommitted Copilot changes are not deployable**, and several of Copilot's completion claims are false or misleading.

**Verdict: NO-GO** for deploying the current local working tree. Two items need action *independently of any deployment*: the live production site and the broken migration.

### Top findings

| # | Severity | Finding | Origin |
|---|---|---|---|
| F-01 | **Critical** | `server/db/safety.sql` enables RLS and creates policies on `risk_reports`, `complaints` and `safety_evidence` **before those tables are created**. `npm run db:init` fails on any database that lacks them, including the current production database. Proven at runtime: `relation "probashi_shield.risk_reports" does not exist`. | Copilot (uncommitted) |
| F-02 | **Critical (live production)** | The deployed revision publishes `admin@demo.com` / `Password123!` and offers a one-click admin login button. That admin can change corridor fee caps that drive every worker's verdict, read and delete any worker's documents, and change any journey. | November baseline, still live |
| F-03 | **High** | Workers can bypass clearance validity. Setting a "deadline" writes the *validity expiry*, so a medical clearance can be made valid until 2099, either before or after it passes. Proven at runtime and reachable from the normal UI. | Engine behaviour from Codex; Copilot exposed it in the UI and tests |
| F-04 | **High** | The new `agency` role returns the **full narrative of pending, unmoderated reports** about that agency, including any identifying text the reporter wrote. This contradicts the UI promise of "private review" and the proposal's defamation safeguard. Proven at runtime. | Copilot (uncommitted) |
| F-05 | **High** | The "defensive RLS" provides no protection. The API connects as a superuser with `BYPASSRLS`, no code ever sets `app.user_id` or `app.role`, and any session can call `set_config('app.role','admin')` to see everything. `users` (password hashes), `audit_logs`, `journey_consents`, `payment_milestones` and `audit_checks` have no RLS at all. Proven at runtime. | Copilot (uncommitted) |
| F-06 | **High** | Risk ledger UI regression: `RiskPage.jsx:125` passes `attachments: []` for **every** role. Admins can no longer view evidence before corroborating a report, and workers can no longer see or withdraw their own evidence. | Copilot (uncommitted) |

### Copilot claims vs. evidence

| Copilot claim | Verdict | Evidence |
|---|---|---|
| Direct rollback alerts for assigned caseworkers | **Partially true** | Works once the migration is repaired. My probe showed `CASE_JOURNEY_ROLLBACK_ALERT` in the caseworker's complaint timeline, with no duplicates on repeated reads. It is only an audit-log row in a complaint timeline: there is no inbox and no push. It is only sent when the worker already has an assigned complaint, it is also sent to closed complaints, and no automated test covers it. |
| Worker deadline editing for all seven stages | **True, but incorrectly designed** | The editor writes `expires_at`, which the engine treats as clearance validity. This enables F-03. An overdue pending step is never flagged (proven). |
| Verified agency role and report view | **Partially true and unsafe** | A JWT role and an `agency_accounts` check exist. There is no API or UI to create or verify the mapping (direct SQL only), no representation-verification process, and the view leaks pending narratives (F-04). |
| Defensive PostgreSQL RLS policies | **False as a protection** | The migration is broken (F-01). Even when repaired, the policies are ineffective and spoofable (F-05). |
| README.md and PROGRESS.md updated | **Partially; now inconsistent** | `PROGRESS.md:11-12` says rollback alerts and the deadline editor are implemented. `README.md:120` still says both "remain open". `README.md:97` reports 54 passing tests, which the working tree no longer reproduces. |
| 50 server tests passed, 1 suite skipped | **True but misleading** | Reproduced: 50 pass and 1 skips. **The skipped suite fails when run** (F-01). |
| Frontend build and lint passed | **True** | Build passes. Lint has 0 errors and 20 warnings. |
| Production deployment and database not modified | **Consistent with evidence** | The live API still returns `Access-Control-Allow-Origin: *`, which is the November behaviour. I could not inspect the production database directly. |
| `HANDOVER.md` | **Missing** | The file does not exist. |

---

## 2. Repository state

| Item | Finding |
|---|---|
| Current branch | `feat/safety-enhancements` at `caec092`. **No upstream is configured.** |
| Local `main` | Also at `caec092`. It is **7 commits ahead of `origin/main`** and has not been pushed. If you push `main`, all seven Codex commits become public at once. |
| `origin/main` (deployed) | `648749b` "docs: add test account credentials for judges" |
| Unpublished commits (Codex, December 10) | `fc76faf` agency reporting, complaints, consent · `50c4d98` payment milestones · `435596a` decision and demo-access hardening · `15f2e41` evidence withdrawal and concurrency · `6d09b2e` redacted audit actors · `c6feb30` migration docs and SafeSpace draft · `caec092` Bangla proposal reconciliation. 57 files, +2,425 / −694 lines vs. `origin/main`. |
| Uncommitted changes (Copilot) | 18 modified files, 220 insertions and 20 deletions: `safety.sql` (+96), `schema.sql`, `middleware/auth.js`, `routes/{journeys,risk,complaints}.js`, `journeyEngine.test.js`, five client files, three i18n files, README and PROGRESS. Nothing is staged. |
| Untracked | `docs/`, dated November 26: documentation HTML and PDF, video script, narration, subtitles, and three MP4s that `docs/video/.gitignore` already ignores. These describe the **November** build. |
| Other branches | Four older feature branches are already merged and match their remotes. |
| Secrets | **None found.** The only database URLs in history are `.env.example` placeholders. `server/.env` exists locally, is gitignored and has never been committed. I did not open it. |
| Line endings | Git warns of LF→CRLF conversion on several Copilot-edited files. This is cosmetic, but expect noisy diffs. |
| Copilot attribution | `README.md:129` and `HACKATHON_SUBMISSION.md:69` credit OpenAI Codex. Copilot's contributions are not credited. |

---

## 3. Original proposal compliance matrix

The requirement IDs follow the proposal's own sections. Statuses use the requested scale. The full gap view is in [GAP_ANALYSIS.md](GAP_ANALYSIS.md).

| ID | Original requirement (proposal §) | Actual implementation | Frontend | Backend | DB | Tests | Issues | Status |
|---|---|---|---|---|---|---|---|---|
| A-1 | §3ক Extract employer, agency licence, salary, fee, destination and job title from offer, demand letter, contract and receipt photos | Gemini with a strict JSON schema; the worker must consent before the file is sent; manual entry as an alternative | `forensics/UploadPanel.jsx`, `DocumentFields.jsx` | `services/forensicsEngine.js:240-273`, `routes/documents.js:144-191` | `documents` | Unavailable-Gemini and bad-signature paths only (`decisionSafety.test.js:30`) | The live Gemini path is untested and needs an API key | IMPLEMENTED BUT INSUFFICIENTLY TESTED |
| A-2 | §3ক Cross-match documents and flag mismatches (e.g. receipt agency ≠ licensee; contract lacks salary) | Detects licence, destination and salary mismatches and a missing salary clause | `AuditResultCard.jsx` | `forensicsEngine.js:332-448` | `audit_checks` | Unit (`decisionSafety.test.js:13`) and integration (Red verdict) | **Agency name vs. licence is not compared**, and employer and job title are not cross-checked (F-10) | PARTIALLY IMPLEMENTED |
| A-3 | §3ক Don't guess on blurry or unclear images; ask the worker to confirm | Every Gemini extraction is `needs_confirmation`; unconfirmed documents are excluded from verdicts; a confirm/correct endpoint exists | `DocumentList.jsx` | `documents.js:323-376`, `forensicsEngine.js:268, 339-344` | `documents.extraction_status` | Exclusion is unit-tested; the confirm endpoint is not tested against a database | — | IMPLEMENTED BUT INSUFFICIENTLY TESTED |
| B-1 | §3খ Fee multiple vs. corridor cap → Green/Amber/Red with the specific rule, source and effective date | Integer-cent banding (Green ≤ cap, Amber ≤ 1.5×, Red above); cites `rule_source` and `effective_date` | `AuditResultCard.jsx`, `FeeRulesCard.jsx` | `forensicsEngine.js:320-326, 403-417`, `admin.js:168-202` | `corridors` | Boundary unit test; integration asserts Red | The logic is correct. Sources and dates are **labelled demo fixtures**: Malaysia 78,990 is a historical figure; the others and all dates are synthetic | COMPLETE AND VERIFIED (logic) · BLOCKED BY EXTERNAL DEPENDENCY (official data) |
| B-2 | §3খ Worker sets country, salary and maximum fee; if no legal path exists, name the conflicting conditions and what change makes a solution possible | Minimal conflict cores (minimal unsatisfiable subsets over 4 constraints) and Pareto-minimal relaxations | `PathwaysPage.jsx` | `services/pathwayOptimizer.js` | `corridors`, `agencies` | 9 unit tests and 1 integration test | Pairs **every** verified agency with every corridor; salary feasibility uses the corridor ceiling (F-13) | COMPLETE AND VERIFIED |
| B-3 | §3খ Design principle: the LLM only reads and explains; testable rules decide | Gemini is used only for extraction. Verdicts, pathways, journey decisions and assistant replies are deterministic. | — | `ragAssistant.js:455-478` (no LLM) | — | Indirect | The assistant no longer uses an LLM at all, so calling it "RAG" is generous (§5 I) | COMPLETE AND VERIFIED |
| C-1 | §3গ Seven ordered stages with **deadline and status tracking** for each | Stages and status are correct, with prerequisites enforced. The "deadline" is stored in the validity-expiry field. | `JourneyStepper.jsx`, `JourneyPage.jsx` | `journeyEngine.js`, `journeys.js:386-415` | `journey_steps` | 6 unit tests | Deadline is conflated with validity (bypass, F-03). A missed deadline on a pending step is never detected (proven). | INCORRECTLY IMPLEMENTED (deadline) · COMPLETE (status) |
| C-2 | §3গ A middle step fails after later steps passed → reopen, block flight-ready, suspend the next payment milestone | Expired or failed steps reopen dependants, revoke flight readiness, freeze payments and block dependent milestones; a scheduled sweep runs without user action | `JourneyBanner.jsx`, `PaymentMilestones.jsx` | `journeyEngine.js:43-76`, `journeys.js:87-213`, `paymentMilestones.js` | `journeys`, `payment_milestones` | Unit, sweep unit, integration (sweep + milestone), my probe | Undermined by F-03; the sweep only runs while the Render instance is awake | COMPLETE AND VERIFIED (mechanism) |
| C-3 | §3গ Notify the worker, nominee and caseworker | In-app only: journey alerts (worker), `NOMINEE_ALERT_DISPATCHED` plus an `updated_since_consent` flag (nominee), and a complaint-timeline entry (caseworker) | `AlertFeed.jsx`, `SharingPage.jsx`, `ComplaintsPage.jsx` | `journeys.js:142-173` | `audit_logs` | Nominee path covered by integration; **caseworker path untested** | No email/SMS/push. The caseworker is only notified when an assigned complaint exists. | PARTIALLY IMPLEMENTED |
| C-4 | §6 A07: step reopens, retry runs, recovery path clearly shown | `retry_count`, `recoveryPlan.nextRequiredAction` | `JourneyBanner.jsx` | `journeyEngine.js:19-41, 130` | `journey_steps.retry_count` | Unit (`journeyEngine.test.js:73`) | — | COMPLETE AND VERIFIED |
| D-1 | §3ঘ Reports clustered by agency, visa and pattern; admin reviews; every step audit-logged | Exact-match grouping (agency + corridor + visa + pattern), `related_count`, reviews with a reason, audit events | `RiskPage.jsx` | `routes/risk.js`, `services/agencyRisk.js` | `risk_reports`, `safety_evidence` | Integration (concurrent duplicate, threshold, withdrawal) | Admins cannot see evidence in the UI (F-06). "Clustering" means exact grouping, not similarity. | COMPLETE AND VERIFIED (API) · INCORRECTLY IMPLEMENTED (current UI) |
| D-2 | §3ঘ, §8 Show only "report under verification" or a risk indicator; never call anyone a fraud | Public indicators appear only after ≥2 reporters, ≥2 distinct file hashes and admin corroboration; directory labels are neutral | `safety.jsx:145-161`, `DirectoryPage.jsx` | `agencyRisk.js` | — | Integration | The agency role sees unmoderated allegations (F-04) | COMPLETE AND VERIFIED (public surfaces) |
| E-1 | §4 Five roles: worker, family nominee (with permission), caseworker, agency, admin | Four roles work and are tested. Agency is partial. | `App.jsx`, `AppNavbar.jsx` | `middleware/auth.js` | `users.role`, `agency_accounts` | Security unit and integration | Agency: no onboarding or verification flow, and a data leak (F-04) | PARTIALLY IMPLEMENTED |
| E-2 | §4 A worker sees only their own data; attempts to change others' records are blocked | Ownership middleware; denials return 403 and are logged; complaints are scope-filtered (404) | — | `auth.js:100-117`, `complaints.js:19` | — | `security.test.js` (fake DB), integration (real DB) | — | COMPLETE AND VERIFIED |
| M01 | Five connected modules; flow upload → result → journey → complaint | All modules exist. Audit → complaint and pathway → journey handoffs exist. | All pages | All routes | — | No automated E2E test. I did not run a browser; Codex reported a Chromium smoke test. | — | IMPLEMENTED BUT INSUFFICIENTLY TESTED |
| M02 | Relational DB (worker, document, check, agency, corridor, rule, journey, step, report, audit log); full CRUD | All entities have foreign keys | — | — | `schema.sql`, `safety.sql` | Integration | Not full CRUD: no profile edit, account deletion or journey deletion; reports and complaints are append-only by design | PARTIALLY IMPLEMENTED |
| M03 | Five roles, **row-level security**, session security | API authorization works. RLS is ineffective. JWT lasts 1 h and lives in `sessionStorage`; there is no server-side revocation. | — | `auth.js`, `safety.sql:16-98` | — | None for RLS | F-01, F-05, F-14 | PARTIALLY IMPLEMENTED (RLS: INCORRECTLY IMPLEMENTED) |
| M04 | Cost and eligibility rules, journey state transitions, multi-condition risk score | Fee bands, pathway constraints, state machine, logistic score over 5 features | — | `forensicsEngine`, `pathwayOptimizer`, `journeyEngine`, `fraudRiskModel` | — | Unit | Risk score is trained on hand-written synthetic profiles (F-11) | COMPLETE AND VERIFIED |
| M05 | Agency search, filter and sort; corridor-based average overcharge aggregation | `/api/agencies` with search, status and sort; admin `overchargeByCountry` | `DirectoryPage.jsx`, `AdminPage.jsx` | `directory.js`, `admin.js:39-46` | — | **None** | Sorting by `risk_score` is meaningless because the column is never populated | IMPLEMENTED BUT INSUFFICIENTLY TESTED |
| M06 | Validation, duplicate document and report detection, manual fallback when the LLM fails | Input validation throughout; SHA-256 duplicate check per worker; 24 h report duplicate rule; manual fallback | `UploadPanel.jsx` | `documents.js:165-167, 186-189`, `risk.js:53-62` | `UNIQUE (worker_id, sha256)` | Report duplicate: integration. Manual fallback: unit. **Document duplicate: not directly tested.** | Cross-worker duplicate documents are not detected | IMPLEMENTED BUT INSUFFICIENTLY TESTED |
| M07 | Mobile-first UI, Bangla/English toggle, keyboard navigation | 447 translation keys in each language, none missing; skip link; responsive stepper; Light/Dark/System themes | `i18n/*`, `App.jsx:35` | — | — | No automated accessibility or visual tests | Two keys are identical in both languages (acceptable) | IMPLEMENTED BUT INSUFFICIENTLY TESTED |
| M08 | Live deployment, README, architecture note, no secrets in the repo | Live, but serving the **November** revision. README with a Mermaid diagram. No secrets in history. | — | — | — | — | Live README publishes admin credentials (F-02) | PARTIALLY IMPLEMENTED |
| X-1 | §6 Extra (A03): audit log; users cannot open other people's cases | Audit log on every action; complaints and evidence scoped | — | `complaints.js`, `auditLogger.js` | `audit_logs` | Integration | Audit log is append-only by convention, not enforced by the database | COMPLETE AND VERIFIED |
| R-1 | §8 Configurable caps with government source and effective date, verified before final numbers | Configurable through the admin API and UI, with an audited diff | `FeeRulesCard.jsx` | `admin.js:121-202` | `corridors` | Security test (role guard only) | Source fields are fixture labels, not government citations | BLOCKED BY EXTERNAL DEPENDENCY |
| R-2 | §8 No BMET integration; seeded registry; stated clearly in the UI and video | Footer, directory hint and assistant all say "synthetic" | `en.js:14`, `safety.js:26` | `seed.sql` | — | — | — | COMPLETE AND VERIFIED |
| R-3 | §8 Synthetic documents only | Demo documents are fictional (`DEMO-RL-*`, `RL-9911`) | — | `documents.js:29-53` | — | — | — | COMPLETE AND VERIFIED |
| DEMO | §7 Rahim from Cumilla, 4.5 lakh Malaysia offer: fee is a multiple of the cap, licence doesn't match the registry, no salary clause → pathways → verified-agency journey → medical expiry → family notified → cross-user block | The seeded case produces a Red verdict at 5.70× (`450000 / 78990`), a DEMO-RL-001 vs RL-9911 licence mismatch, RL-9911 flagged and a missing salary clause | — | — | — | Integration plus my probes | The journey can start with a **flagged** agency, and the agency-verification step is self-attested (F-07) | COMPLETE AND VERIFIED (demo path) |

---

## 4. December enhancements and agent claims

The proposal already contains complaints (M01), worker-permitted nominees (§4), payment-milestone suspension (§3গ) and caseworker notification (§3গ). The table below covers what goes beyond it.

| Enhancement | Not in proposal? | Verified state |
|---|---|---|
| Explicit per-journey consent (invite code, email binding, revocation) | Refines §4 | **Works.** Integration tests show a concurrent accept yields exactly one winner, and revocation is immediate (reads filter `revoked_at IS NULL`). The shared projection is minimised to country, status and step names. |
| Simulated payment milestones | Refines §3গ | **Works.** Per-stage eligibility; rollback blocks; recovery returns the milestone to eligible and requires re-approval. Serialised under the journey row lock. The UI clearly says "No money moves". |
| Complaint case management (tracking UUID, assignment, 5 statuses, request info, timeline, evidence, text summary) | Refines M01 | **Works over HTTP and PostgreSQL.** No false claim of government submission: `safety.js:28-29` says complaints stay in the app. |
| Multilingual assistant | Not in proposal | Deterministic templates in Bangla, Banglish and English. Grounded, with no hallucination path. Not an LLM RAG. |
| Explainable "ML" fraud score | M04 says "multi-condition risk score" | Logistic regression trained at startup on 400 cases sampled from 8 **hand-written profiles**, so it encodes the author's assumptions. The UI calls it "Fraud probability" (`en.js:131`). |
| Agency role (Copilot) | §4 | Unsafe and incomplete (F-04). |
| Defensive RLS (Copilot) | M03 | Broken and ineffective (F-01, F-05). |
| Caseworker rollback alert (Copilot) | §3গ | Partial (C-3). |
| Deadline editor (Copilot) | §3গ | Incorrect (F-03). |

---

## 5. Feature-by-feature review

### A. AI document forensics
- **Strengths.** Consent is required before any file reaches Gemini (`documents.js:162-164`). Magic-byte checks are applied (`forensicsEngine.js:275-281`). The prompt tells the model to ignore instructions embedded in the document (`forensicsEngine.js:251`). The schema is constrained, and SDK errors are sanitised so they never leak model output. Uploaded binaries are **never stored**: only the hash and the extracted fields are kept, which is a good privacy choice. A destination conflict withholds the fee verdict (`forensicsEngine.js:355-361`). There is a timeout (25 s) and a multi-model fallback that degrades to manual entry.
- **Gaps.** Registry matching uses only the licence string (`forensicsEngine.js:372-382`). A forged receipt that pairs a valid licence with a different agency name passes. Employer and job-title consistency are not checked. Duplicate detection works per worker only. The fee-document choice prefers the highest receipt amount, which is reasonable but undocumented to users. There is no AI-failure test against a real provider.
- **Hallucination risk.** Low. Gemini output cannot reach a verdict without worker confirmation, and the explanation text is generated from templates.
- **Misleading output risk.** The gauge label "Fraud probability" overstates what a synthetic-profile model can know (F-11). The explanation text does say "synthetic-data model", which mitigates this.

### B. Cost fairness and pathway optimisation
- Integer-cent arithmetic avoids floating-point drift (`pathwayOptimizer.js:4-9`). Conflict diagnosis enumerates minimal violating subsets correctly over the 4-bit constraint space. Relaxations are filtered to the Pareto-minimal set. Infeasible requests return explanations.
- Every verified agency is paired with every feasible corridor (`pathwayOptimizer.js:184`), which visually implies the agency serves that corridor. This is disclosed in the README but not on the card. Salary feasibility compares against the corridor **ceiling** (`:79`), while the ranking uses the **floor** (`:43`). That's optimistic, though `salaryTargetAboveFloor` flags it.
- **Data honesty: acceptable.** `seed.sql:15-60` labels every value as historical or synthetic, and the effective date is marked as a demo fixture. Nothing presents the values as current government policy. They still need official verification (R-1).

### C. Self-healing journey orchestrator
- **Correct.** Stage ordering is derived from the step name in a generated column (`schema.sql:164-168`). Prerequisites are enforced on pass. Expiry runs before reopening, so simultaneous blockers are all kept. Transitions are logged and idempotent. All writes happen under `SELECT … FOR UPDATE` on the journey (`journeys.js:44-55, 179-186`). The sweep skips overlapping ticks (`index.js:74-87`) and one failing journey doesn't stop the rest. A completed journey ignores later lapses. Repeated reads produced exactly one alert (probe).
- **Deadline manipulation (F-03).** This is proven. All results below are from the runtime probe:

  | Action by the owning worker | Result |
  |---|---|
  | PATCH a passed Medical step with `{expiresAt: "2099-12-31"}` | 200; validity becomes 2099-12-31 (the default would have been 2027-03-10) |
  | Pass Police clearance together with `expiresAt: 2099-01-01` | 200; valid until 2099 |
  | After the rollback, re-pass the expired Medical step with `expiresAt: 2099-12-31` | 200; `retry_count=1`; valid until 2099 |
  | Set a "deadline" on pending Training, then pass it | The deadline becomes the Training **validity expiry**, so the journey will roll back on that date |
  | Set a past "deadline" on pending Immigration | Nothing happens; the step stays pending and the journey stays `in_progress` |

  Root cause: `journeyEngine.js:129` keeps a pre-set `expires_at` on pass, and `journeyEngine.js:139` applies any non-null explicit expiry even to a passed clearance. The comment on `:137-138` claims the opposite. `journeyEngine.test.js:90` and Copilot's new test at `:102` assert this behaviour as intended.
- **Self-attestation.** Every stage, including agency verification, is passed by the worker clicking "Pass". A journey can be created with a **flagged** agency; only revoked agencies are rejected (`journeys.js:277`). The probe confirmed that a worker can self-pass agency verification for a flagged agency. The proposal's demo says "journey starts with a verified agency" (§7.4).
- **Other.** `GET /journeys` for an admin re-evaluates up to 200 journeys sequentially and may write, attributing the change to the reader (`journeys.js:307-318`). A read triggering a write is a design smell, but it is safe under the lock.

### D. Agency risk ledger
- **API: solid.** Duplicate and spam limits are serialised by a user-row lock. Corroboration requires evidence. The publication threshold is ≥2 distinct reporters and ≥2 distinct file hashes. Evidence withdrawal resets the review. Reporter identity is redacted in the admin audit view (`admin.js:101-107`), and `reporter_id` is never returned.
- **Manipulation resistance.** Sybil reports need two accounts plus admin approval, so the admin is the real gate. Account creation is IP-rate-limited, which is ineffective behind Render's proxy (F-08).
- **F-04, agency view.** The probe ran as a verified agency account. A pending report about that agency, containing "I am Karim from Cumilla, phone 01700000000…", came back verbatim. Dismissed reports are also returned.
- **F-06, UI.** `RiskPage.jsx:125` hides all attachments from every role.

### E. Complaints and case management
- Five statuses with a strict transition map (`complaints.js:12-15`). UUID tracking IDs. Caseworkers see only assigned cases; unassigning removes access immediately (probe and integration). The worker view strips assignee IDs. Evidence can be downloaded only by the worker, the assigned caseworker or an admin, as an `octet-stream` attachment with a sandbox CSP. A text summary can be downloaded. The UI doesn't claim government filing.
- **Minor.** `GET /:tracking` takes a `FOR UPDATE` lock for a read (`complaints.js:106-107`), which serialises concurrent viewers. Rollback alerts are written to resolved and rejected complaints too.

### F. Nominee consent and family protection
- **Verified.** Explicit consent checkbox (`sharing.js:86`). The 48-hex code is stored only as a hash and bound to an email, expires after 2 days and is single-use. A concurrent accept produces exactly one winner (integration). The nominee projection excludes notes, fees, documents and evidence. **Revocation is immediate**: the integration test confirms `shared` is empty right after `DELETE`, because every read filters `revoked_at IS NULL`. The legacy `journeys.nominee_id` grants nothing.
- **Gaps.** Alerts are in-app only. The `nominee` role can't be self-registered, so real family members register as `worker` and accept; the role exists only for seeded fixtures. Consent history is kept only as audit events, with no user-facing view of it.

### G. Payment milestone protection
- Verified by integration and probe. Clearly labelled as a **simulation**. The worker both creates the amount and approves its "release", so this demonstrates the control logic rather than any real financial protection. Rollback blocks dependent milestones; earlier milestones stay approved. Recovery requires explicit re-approval. F-03 lets the worker defeat the freeze.

### H. Roles and authorization (backend enforcement)

| Capability | Worker | Nominee | Caseworker | Agency | Admin |
|---|---|---|---|---|---|
| Register | self → worker only | – | – | – | – |
| Directory (`/agencies`, `/corridors`) | public, no authentication required | ← | ← | ← | ← |
| Pathways, assistant, risk simulator | ✔ | ✔ | ✔ | ✔ | ✔ |
| Upload, audit, seed demo documents | own | ✘ | ✘ | ✘ | ✘ |
| Read documents | own | ✘ | ✘ | ✘ | any (`?workerId`) |
| Confirm or delete a document | own | ✘ | ✘ | ✘ | any |
| Create a journey | own | ✘ | ✘ | ✘ | for any worker |
| Read or update journey steps | own | ✘ | ✘ | ✘ | any |
| Create or approve payment milestones | own | ✘ | ✘ | ✘ | read only |
| Invite or revoke a nominee | own journey | ✘ | ✘ | ✘ | ✘ |
| Accept an invite or view shared progress | ✔ (email-bound) | ✔ | ✘ | ✘ | ✘ |
| File a report and attach evidence | own | ✘ | ✘ | ✘ | ✘ |
| Read reports | own | ✘ | ✘ | **own agency, including pending narratives** | all |
| Review reports | ✘ | ✘ | ✘ | ✘ | ✔ |
| File a complaint, respond, manage evidence | own | ✘ | ✘ | ✘ | ✘ |
| Read a complaint and download its evidence | own | ✘ | assigned | ✘ | all |
| Change complaint status | ✘ | ✘ | assigned | ✘ | ✔ |
| Assign a complaint | ✘ | ✘ | ✘ | ✘ | ✔ |
| Admin overview, audit log, fee-rule edits | ✘ | ✘ | ✘ | ✘ | ✔ |

Staff (`admin`, `caseworker`) and `agency` tokens are checked against the database on every request (`auth.js:42-55`). **Worker and nominee tokens are not**: a deleted or demoted worker keeps access for up to an hour (F-14). Frontend route guards in `App.jsx` mirror the backend but are not relied on.

### I. Multilingual assistant
- **Genuinely grounded. It is not an LLM.** Retrieval loads all corridors and agencies, plus the caller's own documents, audits and journeys (`ragAssistant.js:167-207`, all scoped by `worker_id = $1`). Matching uses keywords and regular expressions. Replies come from fixed templates (`:344-422`). Prompt injection is therefore not applicable, and invented fees are impossible: amounts come only from `corridors` or from the user's own quoted number. Unrelated questions get a fixed scope reply. Retrieval failure degrades to the helpline reply. There is a per-user rate limit of 60 per minute.
- **Gaps.** No semantic retrieval, so paraphrased questions fail silently. Bangla replies embed English `rule_source` text and English step names. Calling it "RAG" overstates what it does. I did not independently verify the helpline number 16135 or the cited government URLs.

### J. Frontend and UX
- Build passes. Lint has 0 errors and 20 warnings (purity, set-state-in-effect, Fast Refresh). Translation parity is complete. There is a skip link, `aria-label`s on the steppers, and loading, empty and error components (`SafetyFeedback`, `EmptyState`). Demo credentials appear only when `VITE_DEMO_MODE=true`.
- **Defects.** F-06 attachments hidden. The agency view shows the admin's review description (`RiskPage.jsx:115`). The deadline `<input type="date">` fires a PATCH on every change event and sits inside the pass/fail button row (`JourneyStepper.jsx:76-87`). It is shown labelled "Deadline" while the step displays "Until {date}", the same field under two names.
- **Not verified by me.** Real-device responsiveness, screen-reader behaviour, colour contrast and the dark theme. I did not run a browser.

---

## 6. Database and RLS assessment

| Check | Result (runtime on disposable PostgreSQL 19) |
|---|---|
| Fresh `schema.sql` + `safety.sql` (working tree) | **Fails**: `42P01 relation "probashi_shield.risk_reports" does not exist` |
| Fresh init at committed `caec092` | Passes. The integration suite passes all 5 tests. |
| Working tree with the RLS block moved after the `CREATE TABLE`s (scratch copy only) | Passes all 5 integration tests |
| Connection role | `postgres`, `rolsuper=true`, `rolbypassrls=true`. On Supabase the `postgres` role also bypasses RLS. |
| RLS enabled | `documents`, `journeys`, `journey_steps`, `risk_reports`, `complaints`, `safety_evidence`. **Not forced** on any table. |
| RLS absent | `users` (password hashes), `audit_logs`, `audit_checks`, `journey_consents`, `payment_milestones`, `agency_accounts`, `agencies`, `corridors` |
| Context propagation | **None.** No `set_config` or `SET LOCAL` exists anywhere in the API code. |
| Tenant role, no context | journeys 0, complaints 0, **users 5, audit_logs 27** visible |
| Tenant role as worker 2 (owns nothing) → `set_config('app.role','admin')` in the same session | journeys **0 → 2**. Self-elevation works. |
| Pool identity leakage | Not currently possible, because no session variables are ever set. A naive future implementation using `set_config(..., false)` on pooled connections *would* leak identity between requests. It must use `SET LOCAL` inside a transaction. |
| Foreign keys and constraints | Good: check constraints on every status column, a generated `step_order`, a single-parent check on evidence, uniqueness on report and complaint evidence hashes, `ON DELETE` behaviour chosen deliberately. |
| Migration style | Idempotent `IF NOT EXISTS` and an advisory lock. There is no migration version table and no down-migration. `schema.sql` contains historical MySQL-shape renames. |
| Audit log immutability | Convention only. Nothing revokes UPDATE or DELETE. `resetDemo.js` truncates it, guarded by two flags. |

**Conclusion.** Database-level isolation is **not effective**. Today the database is reachable only by the API (`REVOKE ALL ON SCHEMA … FROM PUBLIC`, and the README advises keeping the schema out of the Supabase Data API), so the real isolation boundary is the API. That boundary works. What's wrong is claiming RLS isolation. See FIX_PLAN P0-3 for the decision and safe validation steps.

---

## 7. Security findings

Severity reflects the practical impact on this application.

| ID | Sev. | Location | Root cause → impact | Reproduction | Fix (deployment note) |
|---|---|---|---|---|---|
| F-01 | Critical | `server/db/safety.sql:19-98` vs `:100-141` | RLS statements are placed before the `CREATE TABLE`s. `db:init` aborts and rolls back, so no December tables can be created. If the code is deployed without the tables, every journey state change fails, because `persistState` queries `complaints` and `journey_consents` (`journeys.js:143-171`). | `npm run db:init -- --schema-only` on a database without `risk_reports`, or run the integration suite | Move the RLS block after the table definitions, or remove it (P0-1). Run the integration suite in CI. |
| F-02 | Critical (live) | `origin/main` `README.md:226-233`, `client/src/api.js` demo button, `seedUsers.js:8` | Public admin credentials on a production deployment that holds real-user-capable data: edit fee caps, read and delete any worker's documents, modify any journey, read emails in audit logs | Public README. **I did not attempt a production login.** | Immediately disable or rotate `admin@demo.com` in the production database and rotate `JWT_SECRET`. Remove the credentials from the public README. This does not require deploying the new code. |
| F-03 | High | `server/services/journeyEngine.js:129, 139`; `client/src/components/journey/JourneyStepper.jsx:76-87` | Deadline and validity share one field, and an explicit expiry overrides validity rules. Clearance expiry can be bypassed indefinitely, defeating A07 and the payment freeze. | Probe table in §5 C | Separate `due_at` from `valid_until`; cap clearance validity to rule-derived maximums; reject explicit validity edits by workers (P0-4) |
| F-04 | High | `server/routes/risk.js:21-34` | The agency query returns `narrative` for every status. Unverified allegations and reporter-identifying text reach the accused agency, creating retaliation risk for vulnerable workers. | Probe: agency `GET /api/risk` | Return aggregates of corroborated reports only, or drop the agency report view until a moderated right-of-reply design exists (P0-5) |
| F-05 | High (assurance) | `server/db/safety.sql:16-98`; no context code anywhere | Policies trust session variables that any client can set; the owner and superuser bypass them; key tables are uncovered. Docs claim protection that doesn't exist. | §6 | Remove the policies and the claim, or implement them properly (P0-3) |
| F-06 | High (functional) | `client/src/pages/RiskPage.jsx:125` | `attachments: []` is applied to all roles. Admins corroborate without seeing evidence; workers can't withdraw evidence through the UI. | Open `/risk` as a worker or admin after attaching a file | Override only for `agency`, or remove the agency view (P0-5) |
| F-07 | Medium | `server/routes/journeys.js:277`; `journeyEngine.js` (no agency check) | A journey can start with a flagged agency, and agency verification is self-attested | Probe | Block or warn on flagged agencies; derive stage 1 from the directory status (P1-3) |
| F-08 | Medium | `server/index.js:19-20`, `server/middleware/rateLimit.js:2`, `server/routes/auth.js:28, 83` | `trust proxy` is off by default, so on Render `req.ip` is likely the proxy address and the IP buckets become shared across all users. Twelve sign-ups per hour site-wide and 40 logins per 15 minutes site-wide could lock out judges. **Plausible; needs confirmation on Render.** | Load-test register on staging | Set `TRUST_PROXY_HOPS` after checking `X-Forwarded-For` on Render; add per-account keys (P1-6) |
| F-09 | Medium | `README.md:97, 120`, `PROGRESS.md:9-14`, `HACKATHON_SUBMISSION.md` | Documentation contradicts itself and reports results that can't be reproduced. Misleading to judges and to you. | — | P1-7 |
| F-10 | Medium | `server/services/forensicsEngine.js:372-382` | Agency name vs. registry licence is never compared, and employer is not cross-checked | Receipt with licence `DEMO-RL-001` and name "Fake Ltd" → reported as verified | P1-4 |
| F-11 | Medium (responsible AI) | `client/src/i18n/en.js:131`; `server/services/fraudRiskModel.js:10-19, 70` | A "Fraud probability" percentage comes from a model trained on hand-authored profiles | — | Rename to "illustrative risk score"; show calibration caveats (P1-5) |
| F-12 | Medium | `server/routes/journeys.js:142-166` | Caseworker alert is a passive timeline row; only sent when a complaint is assigned; also sent to closed cases; untested | Probe | P1-2 |
| F-13 | Low | `server/services/pathwayOptimizer.js:43, 79, 184` | Agency × corridor cartesian product; salary measured against the ceiling | — | P2 |
| F-14 | Low | `server/middleware/auth.js:42-56` | Worker and nominee tokens are not revalidated; no server-side logout | Delete a worker → token still works for ≤1 h | P2 |
| F-15 | Low | `client/package.json:25` | `shadcn` CLI is in production `dependencies` (critical `cross-spawn` advisory, dev-time only, not in the bundle). The server has 0 vulnerabilities. | `npm audit --omit=dev` | Move to `devDependencies`; update |
| F-16 | Low | `server/services/safetyRecords.js:24-34` | Evidence type check is a magic-byte prefix; no malware scanning; stored as `bytea` with no retention limit. Downloads use `octet-stream` with a sandbox CSP and `nosniff`, which is good. | — | Documented gap; P2 |
| F-17 | Low | `server/routes/complaints.js:106-107` | Read path takes a row lock | — | Use a plain `SELECT` |
| F-18 | Low | `server/routes/journeys.js:76-80, 307-318` | A read triggers a write attributed to the reader; admin list runs up to 200 sequential syncs | — | Have only the sweep write; P3 |

**Checked and found adequate:** SQL injection (all queries parameterised; dynamic identifiers come from allowlists in `admin.js:179-183`, `directory.js:62`, `safetyRecords.js:47`). XSS (React escaping; no `dangerouslySetInnerHTML` in the changed files; evidence never rendered inline). CSRF (bearer tokens in `sessionStorage`, no cookies). JWT validation (HS256 pinned, issuer checked; `alg=none` and wrong-issuer tokens tested). Registration privilege escalation (role fixed in SQL; tested). Upload size limits (2 MB evidence, 10 MB documents). Rejection of unknown query keys. Sanitised error responses. Login timing equalisation. No secrets in the repository.

---

## 8. Testing results

| Command | Environment | Result |
|---|---|---|
| `cd server && npm test` | No database URL (Copilot's configuration) | **50 passed, 0 failed, 1 skipped** (~9 s) |
| `SAFETY_TEST_DATABASE_URL=… node --test test/safety.integration.test.js` | Disposable local PG 19, **working tree** | **1 failed**: `42P01 risk_reports does not exist` |
| Same | Committed `caec092` exported with `git archive` | **5/5 passed** |
| Same | Working tree with the RLS block moved (scratch copy only) | **5/5 passed** |
| Custom probe script (deadline, agency, alerts, RLS) | Disposable PG 19, repaired scratch copy | All hypotheses in §5–6 confirmed |
| `cd client && npm run lint` | — | 0 errors, 20 warnings |
| `vite build` (output written to the temporary folder) | — | Passed in 4.5 s; largest chunk 383 kB (123 kB gzipped) |
| `npm audit --omit=dev` | Server | 0 vulnerabilities |
| `npm audit --omit=dev` | Client | 5 (1 critical, 4 moderate), all through the `shadcn` CLI |
| Live `GET /` and `GET /api/health` | Production, read-only | 200 / 200, `database: up`; CORS `*` (the November code) |

**Test quality.**
- `security.test.js` runs the real middleware and routes but replaces the database with a **regex-matched fake**. It proves the route guards, not SQL scoping.
- The integration suite is the strongest evidence in the repository, but it is opt-in and was skipped in Copilot's run.
- `journeyEngine.test.js:90, 102` **asserts the bypass as intended behaviour.**
- No automated tests exist for: the agency role, caseworker rollback alerts, deadline abuse, RLS, migration upgrade from the production schema, directory search and aggregation, document duplicate upload, the live Gemini path, the frontend, or end-to-end flows in a browser.

---

## 9. Architecture and engineering quality

- **Good.** A clear split between routes (HTTP and authorization), services (pure decision logic) and the database. Pure, unit-testable engines (`journeyEngine`, `pathwayOptimizer`, `forensicsEngine`). Consistent transaction and lock patterns. Error responses with stable `publicCode`s. Small dependency surface. No overengineering in the core.
- **Inconsistent patterns.** Three different error helpers: `requestError` in `journeys.js`, `safetyRecords.requestError`, and inline `res.status`. Two authorization styles: `verifyResourceAccess` middleware versus SQL `scope` strings in complaints and risk. The agency branch in `risk.js` duplicates the query instead of extending `scope`. Copilot's RLS adds a third, unused layer.
- **Technical debt.** No migration versioning. `schema.sql` mixes the current schema with MySQL legacy renames. `migrateMysql.js` and the `mysql2` dependency are dead weight now. Reads have write side effects. Rate limits are in-memory and per instance. The sweep depends on the web process staying awake. `agencies.risk_score` is never populated, yet it is exposed as a sort key.
- **Scalability.** Adequate for a demo or pilot (pool of 5, LIMIT 100–200 lists). Bottlenecks would be the admin journey list, the per-request `reviewedSignals` aggregation (`directory.js:71`, `documents.js:227`) and evidence stored as `bytea`.
- **Did previous agents add complexity?** Codex's work is consistent with the codebase. Copilot's changes are small, but they introduced a broken migration, an unused security layer and a UI regression, and they shipped without running the suite that would have caught the first.

---

## 10. Deployment readiness

| Area | State |
|---|---|
| Vercel | SPA rewrite present. The build needs `VITE_API_URL`; `VITE_DEMO_MODE` must stay `false` on a public deployment. |
| Render | Needs `DATABASE_URL`, `JWT_SECRET`, `CLIENT_ORIGINS` (**new and required**: the new code has a strict CORS allowlist, so a missing value blocks the live frontend), `TRUST_PROXY_HOPS`, `DEMO_MODE`, and optionally `GEMINI_API_KEY` and `JOURNEY_SWEEP_INTERVAL_MS`. On a free plan the sweep pauses while the instance sleeps. |
| Supabase | `safety.sql` must be applied **before** the new API starts. It currently fails (F-01). There is no rollback script; a rollback means restoring a backup. |
| Shared demo accounts | The new code refuses `admin@demo.com` and `caseworker@demo.com` (`auth.js:7`). The existing rows remain in the production database and should be deleted or disabled. |
| Order | Back up → fix F-01 → test the upgrade on a copy of the production schema → apply the migration → deploy the API with the new environment variables → deploy the client → run the smoke tests in README §Migrate step 4. |

**Conclusion: NO-GO.** The migration cannot be applied (F-01), and the build contains a privacy leak (F-04), a safety bypass (F-03) and a moderation UI regression (F-06). Separately, F-02 is exposed in production **now**, and fixing it requires no deployment.

---

## 11. GenHacks readiness (no probability estimates)

- **Problem significance: strong.** The proposal's sources describe overcharging, middlemen and trafficking. The worker-centred framing is credible.
- **Genuine technical differentiators.** (1) The A07 rollback engine: deterministic and transactional, with an unattended sweep and payment-milestone reconciliation. (2) Exact minimal-conflict diagnosis for A02 with Pareto relaxations. (3) Neuro-symbolic separation: the LLM extracts, the worker confirms, rules decide. (4) A consent model with a revocable, minimised projection. (5) A moderated ledger whose publication threshold resists a single allegation.
- **Marketing claims vs. reality.** "RAG assistant" is really templates. "ML fraud probability" comes from a synthetic-profile model. "Row-level security" is ineffective. The "agentic" label applies only loosely: the system is rule-driven automation with one LLM extraction step. "Notifications" are in-app log rows. The live site is the November build.
- **Biggest weaknesses.** The F-01 to F-06 issues; no real data source (everything is a fixture); self-attested journey stages; the live deployment exposure; and submission docs written for *SafeSpace Hacks* that themselves flag that development fell outside the build window (`README.md:127`, `HACKATHON_SUBMISSION.md:71`). There is no GenHacks-specific material, and **you need to check GenHacks' rules on pre-existing projects.**
- **Highest-impact improvements.** Fix the P0 items. Deploy a staging build of the December revision with a fresh demo video. Rename the overclaimed features honestly. Add one real, cited data source, even a small one (see §12). Add a browser E2E test of the five-step demo.

---

## 12. GovSync architectural readiness

| Topic | Current state |
|---|---|
| Synthetic agency data | `server/db/seed.sql:1-13` (6 fixtures); `server/routes/documents.js:29-53` (demo documents); `server/db/seedUsers.js`; the risk model's training profiles in `fraudRiskModel.js:10-19` |
| Historical or synthetic fee rules | `seed.sql:15-60`: Malaysia 78,990 BDT is historical; SA/AE/QA/SG caps, all salary ranges, risk levels and the 2026-01-01 effective dates are synthetic |
| Provenance support | `corridors.rule_source` (free text, ≤500 characters) and `effective_date`; corridor edits are audited with a before/after diff; `audit_checks` store `rule_version` and a full corridor snapshot, so past verdicts are reproducible. **`agencies` has no source, retrieval date or registry-status history.** |
| Required schema changes | `data_sources` (authority, URL, document hash, retrieved_at); versioned `corridor_rules` (valid_from/valid_to, source_id, superseded_by) instead of overwriting `corridors`; `agency_registry_records` with licence-status history and source_id; separate `registry_status` (from the government) from `review_status` (from ProbashiShield). Today `agencies.status = 'flagged'` mixes the two. |
| Licence verification integration points | `documents.js:224` (audit agency load), `forensicsEngine.js:372-382` (matching), `pathways.js:21-27`, `journeys.js:273-277` (journey creation), `ragAssistant.js:173` |
| Government-grounded RAG integration points | `ragAssistant.js:167-207` (`retrieveRows`) and `staticFacts` (`:69-125`). There is no document store or chunk index yet, so a corpus table with citations is needed and template rendering should be kept for numeric claims. |
| Licence-status-triggered journey protection | Model it on `sweepExpiredJourneys` (`journeys.js:192-213`): a registry-change sweep marks stage 1 `failed`, and the existing engine then rolls back and freezes. Requires stage 1 to stop being self-attested (F-07). |
| Conflicts to plan for | Self-attested stages; licence normalisation (`licenseKey`) against real RL formats; the public directory endpoint showing government status beside app review indicators; the unused `risk_score` column; the per-corridor uniqueness of `country_code` (`schema.sql:31`) prevents several job categories per country. |

---

## 13. Known limitations of this audit

- I did not log in to, write to or load-test production. F-02 is based on the deployed source and the public README.
- No browser or device testing; accessibility and responsiveness were assessed from code only.
- The Gemini extraction path was not exercised (no API key used).
- The helpline number, government URLs and the proposal's cited statistics were not independently verified.
- RLS was validated on PostgreSQL 19 locally. Supabase's role setup differs in detail but has the same `BYPASSRLS` property for `postgres`.
- F-08 (proxy IP) is inferred from code and standard Render behaviour, not observed.

## 14. Final verdict

**NO-GO for deployment of the current working tree.**

- **Do now, independent of the code:** disable or rotate the public demo admin in production and rotate `JWT_SECRET` (F-02).
- **Before any deployment:** fix F-01, F-03, F-04, F-05 (remove or implement properly) and F-06, then run the PostgreSQL integration suite, which must not be skipped, against a copy of the production schema.

The core proposal requirements (A02 conflict diagnosis, A07 rollback with payment freeze and family notice, cross-user isolation, the demo story) are genuinely implemented and verified in Codex's committed code. Most of the remediation is undoing or correcting Copilot's uncommitted changes, plus addressing older design issues around deadlines and self-attestation.
