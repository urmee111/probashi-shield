# ProbashiShield — Handover

**Branch:** `fix/security-and-proposal-completion`, merged into `main` by PR #6 (`b7c8416`) · **Live deployment:** `b7c8416` on Render and Vercel; production database migrated on December 10, 2026 ([record](DEPLOYMENT_RUNBOOK.md#production-migration-record--december-10-2026))

This note is for whoever maintains, deploys or extends ProbashiShield next. It covers what changed in the remediation, how to run and verify it, what an operator still has to do, and what remains open. For detail, see [AUDIT_REPORT.md](AUDIT_REPORT.md) for the findings, [FIX_PLAN.md](FIX_PLAN.md#remediation-status) for the evidence behind each item, and [DEPLOYMENT_RUNBOOK.md](DEPLOYMENT_RUNBOOK.md) for operations.

## 1. Before anything else: the live site

The remediation is live and the production database is migrated (verified December 10, 2026). The published demo administrator (`admin@demo.com`) can no longer sign in: the deployed code refuses privileged `@demo.com` accounts at sign-in and on every request. Its password is still in public Git history, so it must never protect a privileged account. The production audit log has no administrator activity, but the November code did not log sign-ins or administrator page views, so that is not proof the account was never used. Remaining owner actions are in §5.

## 2. What changed

| Area | Change |
|---|---|
| Migrations | Fixed the order so a fresh install works. Tested on a fresh install, on an upgrade from the November production schema (records preserved, result identical to fresh), for idempotency, and for rollback on failure. Each applied file is recorded with its content hash in `schema_migrations`. |
| Database security | Removed the row-level security policies, which had no effect because the API is the table owner. No RLS is claimed. Supabase's `anon` and `authenticated` roles are revoked from the schema. The audit log is append-only (trigger). An optional `probashi_app` role can only read and write rows; the whole HTTP test suite runs as that role. |
| Sessions | Every token is re-checked against the account on each request, so a role change, email change or deleted account ends the session at once. Signing out revokes that token. Raising `users.session_version` ends every session of one account. |
| Demo safety | `@demo.com` accounts can never hold a privileged role, and privileged accounts using the published password cannot sign in. |
| Journey | Target dates (`due_at`) are separate from clearance validity (`expires_at`). Workers cannot extend validity; an administrator override needs a reason and is audited. Overdue stages alert once without rolling back. Stage 1 (agency verification) is decided by the directory through a registry seam. Flagged or revoked agencies cannot start a journey. Rollbacks found during a read are recorded as system actions. `npm run sweep` runs one sweep for an external scheduler. |
| Caseworkers | Inbox of rollback and recovery notifications for open, assigned cases, with read state and no duplicates. |
| Agencies | Agencies see only published aggregate patterns about themselves. A representative is approved by an administrator, who records how they were confirmed. Approve, reject and revoke are audited. Representatives can file dispute and correction requests. This is a ProbashiShield decision, never presented as government verification. |
| Forensics | Compares agency name against the licence holder, employer and job title across documents, and salary against the corridor range. Name normalization avoids flagging spelling or transliteration variants. The model score is labelled as an illustrative score out of 100 from a synthetic model, not a probability. |
| Rate limits | Sign-in failures are counted per account and address (10), with an account-wide ceiling (100). Registration is limited per address (12 an hour) and overall (300 an hour). |
| Complaints | Viewing a case or downloading its evidence no longer takes a row lock. |
| Dependencies | `shadcn` moved to devDependencies; `npm audit` is clean for client and server. |
| Tests and CI | The PostgreSQL suite is mandatory in CI and fails if anything is skipped. A Playwright suite runs the 14-step proposal demo in a browser. |
| Accessibility | Colour contrast now meets WCAG AA in both themes. Dark-theme green and terracotta have separate shades for text and solid fills, faint text is stronger, gold text on light backgrounds is darker, and the toast colours are darker. The browser suite fails on serious or critical axe violations. |

## 3. Running and verifying

Prerequisites: Node 22+ and a **disposable local** PostgreSQL server. Tests refuse any database that is not on localhost or is not named `probashi_shield_test`.

```sh
export SAFETY_TEST_DATABASE_URL=postgres://postgres:<password>@127.0.0.1:<port>/probashi_shield_test
```

| What | Command (from) | Last result (December 10, 2026) |
|---|---|---|
| Server unit, migration, authorization, security and PostgreSQL integration tests | `REQUIRE_DB_TESTS=true npm test` (`server/`) | 86 passed, 0 failed, 0 skipped |
| Client lint | `npm run lint` (`client/`) | 0 errors, 19 warnings (React hook and Fast Refresh patterns, unchanged from before the remediation). Correction: commit `5101db7` added 4 lint errors in `client/e2e/fixtures.js`, because the React hooks rule mistook Playwright's `use()` for a hook, and the documentation in `a02ba51` missed them. A lint override for `e2e/` fixes them. |
| Client production build | `npm run build` (`client/`) | Passed |
| Dependency audit | `npm audit` (`client/`, `server/`) | 0 vulnerabilities in both |
| Browser end-to-end | `npm run test:e2e` (`client/`; uses the installed Chrome) | 2 passed: desktop English light (1.3 min) and mobile Bangla dark (1.1 min), all 14 steps in each |
| Accessibility (axe, WCAG 2 A/AA, during the browser run) | included in the browser run | No violations on any of the 11 scanned pages in either project (22 scans). The suite fails on any serious or critical violation. axe is automated: it does not replace a manual screen-reader or real-device check |

The browser suite starts its own API (port 5055, as `probashi_app`) and Vite client (port 5175). Before each project it resets the separate `probashi_shield_test_e2e` database with `server/e2e/prepare.js`. The report goes to `client/e2e-report`.

## 4. Requirement matrix

Status against the approved remediation brief. ✅ done and verified · 🟡 partly done · ⏳ needs the owner or an external service · ❌ not done.

| Requirement | Status | Evidence |
|---|---|---|
| Remove broken RLS (Option A); keep server-side authorization | ✅ | `3351fc5`; migration test checks no policies and no RLS |
| Keep the schema away from the Supabase Data API | ✅ | Migration test: `anon` and `authenticated` get permission denied |
| Investigate a least-privilege app role | ✅ locally · ⏳ Supabase | `9556b23`; runbook §2.5a |
| Do not claim RLS or tenant isolation | ✅ | README, PROGRESS, GAP_ANALYSIS |
| Preserve earlier work; checkpoint Copilot's changes | ✅ | `52bb76a`; Codex commits untouched |
| Production exposure instructions | ✅ written · ⏳ owner | Runbook Part 1 |
| Dev-branch demo safeguards | ✅ | `d8f93e7`; integration test |
| Migration repair, upgrade, idempotency | ✅ | `migration.integration.test.js` |
| Validity vs. target dates; audited override; overdue | ✅ | `704ed55`; unit and integration tests |
| Agency privacy; evidence for reviewers | ✅ | `5b373be`; integration and browser tests |
| Mandatory PostgreSQL CI | ✅ locally · ⏳ first run on GitHub needs a push | `.github/workflows/test.yml` |
| Deployment runbook | ✅ (not executed) | DEPLOYMENT_RUNBOOK.md |
| Caseworker inbox | ✅ | `6398f6d` |
| Agency verification from the registry | ✅ | `14cf3ea` |
| Forensics comparisons | ✅ | `35ca6ea` |
| Agency role completion | ✅ | `b64c824` |
| Honest AI and data labels | ✅ | `484bb11` |
| Directory, aggregation, duplicate tests | ✅ | `a1fc146` |
| Rate limits behind the proxy | ✅ code · ⏳ hop count on staging | `a1fc146` |
| Worker and nominee revalidation; session invalidation | ✅ | `b64c824`, `d97a7b4` |
| Audit log integrity | ✅ | `9556b23` |
| Migration versioning | 🟡 recorded with hashes; not numbered files | `4be6dd8`, `01cf63b` |
| Dependency vulnerabilities | ✅ | `3dff5b0` |
| Sweep reliability | 🟡 one-shot command; scheduling needs a paid service | `2fdfc6c` |
| GET side effects; complaint read lock | 🟡 attribution fixed, reads still persist lapses · ✅ lock removed | `2fdfc6c`, `9556b23` |
| Evidence security and retention | ❌ malware scanning and retention need an external scanner and a retention policy | AUDIT F-16 |
| Accessibility and mobile | 🟡 axe is clean on desktop and mobile in both themes and languages, and violations now fail the suite. No manual screen-reader or real-device audit has been done | `client/e2e/fixtures.js` |
| Lint warnings | ❌ 19 remain (no errors) | FIX_PLAN P2-11 |
| Browser E2E of the 14 steps | ✅ | `client/e2e/demo.spec.js` |
| GovSync | Not implemented, by instruction; seams below | — |

## 5. Operator actions still needed

Done on December 10, 2026: backups, staging rehearsal, production migration and live verification (runbook record). Still needed:

1. Rotate `JWT_SECRET` on Render (this signs everyone out once).
2. Reset the Supabase database password, then update `DATABASE_URL` on Render and in the local `server/.env`.
3. Set `TRUST_PROXY_HOPS=1` on Render, so sign-in limits see each visitor's own address.
4. Create a permanent administrator: register on the site with a private email and a strong password, then promote that one account (runbook record).
5. Decide whether the live site is a demo or production. With `DEMO_MODE` and `VITE_DEMO_MODE` unset, the published worker and nominee demo accounts and the demo buttons are off. Set both to `true` (then redeploy Vercel) only if judges still need the one-click demo.
6. Decide on a scheduler for `npm run sweep` (for example, a Render cron job, which is billed).
7. Optional: try the `probashi_app` least-privilege role (runbook §2.5a).

## 6. Open items

- **No row-level security.** Isolation depends on the API's checks, which the tests exercise extensively. RLS would need the API to set a verified per-request identity under a non-owner role, which is a larger design change.
- **Evidence:** file-type check by signature only, no malware scanning, stored in the database, and no retention or purge policy. These need an external scanner and a policy decision.
- **Reads persist a discovered lapse** until a scheduled sweep is guaranteed.
- **Accessibility:** automated axe checks are clean, but no manual screen-reader or real-device audit has been done. 19 lint warnings remain.
- **Data:** corridor caps, salaries and agencies are synthetic or historical fixtures; `risk_score` is never populated.
- **Out-of-app alerts** (email or SMS) and profile editing, data export and account deletion are not built.

## 7. GovSync readiness

GovSync is not implemented. These seams are ready for it:

- **Agency registry.** `server/services/agencyRegistry.js` `checkAgency()` is the only place journeys ask whether an agency may recruit. It returns `{ verified, status, source, official, checkedAt }`. Today `source` is `demo_directory` and `official` is `false`. A government feed replaces the lookup without changing callers. Stage 1 can only be passed by this check (role `registry`), and `POST /journeys/:id/agency-check` re-runs it.
- **Licence-status workflows.** A licence change can trigger the same locked journey evaluation the sweep uses (`syncJourney`), so a suspended licence could reopen stage 1 and block payments through the existing rollback path.
- **Corridor rules.** Fee caps already carry `rule_source` and `effective_date`, and audits show them. Official policies can populate these columns.
- **Assistant.** Retrieval is scoped and answers are template-rendered. A government corpus can be added as another retrieval source while numeric answers stay deterministic (FIX_PLAN P3-5).

## 8. Credits

The project author designed and built ProbashiShield. AI assistants helped under the author's direction. **OpenAI Codex** helped with the December follow-up (`fc76faf` to `caec092`). **GitHub Copilot** drafted further safety changes, checkpointed unreviewed in `52bb76a`; the audit found defects in them, since fixed. **Claude Code** (Anthropic) wrote the audit and this remediation.

Eligibility for any hackathon is not claimed here. See the date disclosure in [HACKATHON_SUBMISSION.md](HACKATHON_SUBMISSION.md).
