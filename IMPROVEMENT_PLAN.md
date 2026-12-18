# ShottiKina: GenHacks Open improvement plan

**Goal:** submit a polished, evidence-backed ShottiKina to GenHacks Open.
**Deadline:** submission period ends **December 26, 2026**. Target submit: **December 25, 2026** (one day buffer).
**Plan start:** December 11, 2026.

Product story: **Detect → Verify → Act → Explain → Prove.**

> **Dec 14: the work continues in [SHOTTIKINA_PLAN.md](SHOTTIKINA_PLAN.md)** (rename to সত্যি কিনা · ShottiKina, public access, Bangla first). The owner set the order: SHOTTIKINA Phases 1–6, then Phase 6 here (submission). The open items of Phases 4 and 5 below are done inside SHOTTIKINA Phases 4, 5 and 6; each item says where. Its rules (branch and PR per phase, no merge or deploy without approval) still apply.

## How we work

1. Phases run in order. A phase ends only when every item in its checklist is ticked **and** its "Done when" checks pass.
2. When a phase ends, tick its items here, note the date and the PR, and update "Progress" below.
3. Each phase gets its own branch from `main` and its own pull request.
4. Nothing is merged and nothing is deployed to production without the owner's approval.
5. Adding a new dependency or external service needs the owner's approval first.
6. Never commit secrets, database backups, personal documents or the local `docs/` folder.
7. If time runs short, cut from the **cut order** at the bottom, never from the "never cut" list.

Tracks:
- **A (Claude):** code, tests, documentation.
- **B (owner):** data collection, accounts and secrets, outreach, testing on real devices, video.

## Progress

| Phase | Days | Status | Finished | PR |
|---|---|---|---|---|
| 0. Foundation | 1–2 | Done | Dec 11 | #8 (docs), #9 |
| 1. Hero features | 2–7 | Done | Dec 14 (production migration) | #10 |
| 2. GovSync (RAIMS) | 5–9 | In progress: the licence registry is live (daily sync on since Dec 14); fee, country and circular sources wait for Track B data | | #11 (merged) |
| 3. AI depth | 7–10 | Done (merged and deployed) | Dec 14 | #12 |
| 4. Worker tools | 9–11 | Done inside SHOTTIKINA 4 and 5, except fraud patterns (after the hackathon) | Dec 15 | #17, #18 |
| 5. Proof and evaluation | 10–13 | Track A done inside SHOTTIKINA Phase 6, PR to come; Track B (real examples, interviews) open | | |
| 6. Submission | 13–15 | Not started; runs after SHOTTIKINA Phase 6 | | |

---

## Phase 0: Foundation (Day 1–2)

**Track A**
- [x] Verify each original-proposal feature and fix anything broken (Dec 11). Nothing was broken; nine of the ten exist, RLS does not (see below).
  - How: 86/86 server tests including the PostgreSQL integration suite, the full browser walkthrough (desktop English light and mobile Bangla dark, with the axe gate), and read-only checks on the live API with the three demo accounts.
  - Limit: staff views (admin, caseworker, agency) were verified locally only. The live site has no staff demo accounts by design.
  - [x] Agency risk ledger (reporting, clustering, moderation)
  - [x] Complaint and case management
  - [ ] Database row-level security (RLS): **not implemented** (corrected Dec 11; it was ticked by mistake). `server/db/safety.sql` deliberately creates no policies and access control lives in the API. Production connects as the schema owner, which bypasses RLS. Moved to Phase 5 as a decision.
  - [x] Family nominee consent and access revocation
  - [x] Individual payment milestone protection
  - [x] Caseworker dashboard
  - [x] Restricted agency role and dashboard
  - [x] Duplicate document and fraud report detection
  - [x] Worker, nominee and caseworker notifications
  - [x] Seven-stage journey deadline management
- [x] Cold start: the client now shows a "starting the server" notice (English and Bangla) when `/api/health` is slow, with a retry if it never answers; the network error text is friendlier (Dec 11). Uptime ping steps are under Track B.
- [x] Mobile layout pass: 22 pages across all five roles at 360 px, English and Bangla, no horizontal overflow (Dec 11)
- [x] Accessibility pass: the axe gate (WCAG 2 A/AA, no serious or critical issues) passes in both projects (Dec 11)
- [x] Performance pass: routes are already lazy-loaded; main chunk 123 KB gzipped; live health check answers in under 1 s when warm. No change needed (Dec 11)

**Track B**
- [x] Confirm GenHacks Open eligibility and rules (owner confirmed eligible)
- [x] Rotate `JWT_SECRET` on Render (owner, Dec 11)
- [x] ~~Reset the Supabase database password~~ Owner chose not to rotate it. Mitigation: the only local copy (`server/.env`) was replaced with a local-only address on Dec 11. Rotate it if exposure is ever suspected.
- [x] Set `TRUST_PROXY_HOPS=1` on Render (owner, Dec 11). Live check: the 11th failed login returns 429 even with a different spoofed `X-Forwarded-For` on every attempt.
- [x] Create the permanent admin account (owner, Dec 11)
- [x] Set up the uptime ping (owner, UptimeRobot, 5-minute interval): a free UptimeRobot HTTP monitor on `https://probashi-shield.onrender.com/api/health` every 5 minutes, so Render's free plan does not go to sleep
- [x] Open a pull request for the three GenHacks documentation commits still on `docs/production-migration-record` (they were pushed after PR #7 was merged)

**Done when:** every proposal feature works on the live site or has a fix PR; CI is green; the app loads usably on a phone.

---

## Phase 1: Hero features (Day 2–7)

- [x] **Proactive Threat Response Engine.** When an agency's licence leaves Active, find affected workers, freeze their journeys through the existing self-healing engine, hold payment milestones, alert nominees and caseworkers, and write it all to the audit log. *(Dec 11: `changeAgencyStatus`, `agency_status_events`, admin licence card with a two-step confirm, worker notice; restoring the licence recovers the journey. Needs the schema migration in production.)*
- [x] **Agent Decision Trace.** One reusable timeline component showing what was detected, which source was checked, which rule applied and what action followed. Used by document audit, pathway optimizer, journey rollback and threat response. *(Dec 11: `GET /journeys/:id/trace` built from the audit log; also on the scam check.)*
- [x] **Scam Message Detector.** Paste a WhatsApp, Messenger or SMS message in Bangla, Banglish or English. Rule patterns plus Gemini classification, with rule-only fallback when Gemini fails. Agency names in the message are checked against the registry. *(Dec 11: `/scam-check`. Gemini only with consent, on a masked copy, with quotes verified; the message is never stored.)*
- [x] **Cross-document consistency.** Detect salary, employer and agency mismatches across offer letter, contract and visa. *(Salary, employer, job title, licence, agency name and destination checks already existed. Dec 11 added a receipt for more than the fee written in the contract. Visa-expiry checks need new extraction fields and are left for Phase 3.)*
- [x] **Prompt injection guard.** Instructions inside documents and messages are ignored; covered by tests. *(Dec 11: shared guard for English, Bangla and Banglish, resistant to zero-width characters; such text is flagged as a warning and never changes a verdict. `test/promptInjection.test.js` covers extraction, audit, scam check and assistant.)*
- [x] **Explainable risk scoring.** Show how much each factor contributed to the fraud risk score. *(Dec 11: each factor shows the score without it.)*

**Done when:** each feature has tests, works on the live demo accounts and shows a decision trace.

---

## Phase 2: GovSync via the BMET RAIMS public registry (Day 5–9)

Source: `https://raims.oep.gov.bd/agencies` (public, no login; robots.txt allows all). No official API exists, so we read the public page.

Rules for this source:
- Fetch from the server only, at most once a day, with a clear User-Agent. Never fetch per user request.
- Store only licence number, agency name, licence status and validity date. Do not store phone numbers or addresses.
- Keep every snapshot with source URL, fetch time and content hash. If a fetch or parse fails, keep the last good snapshot and show its age.
- Treat any status other than Active, including "Server Locked", as not verified.
- Keep demo agencies clearly labelled and separate from official data.
- Credit "BMET RAIMS public registry" wherever the data appears. Consider emailing BMET to tell them about the use.

Checklist:
- [x] Local proof of concept: fetch, parse, count agencies by status (Dec 13; the owner delegated the review). One fetch: 2,863 agencies, 0 parse problems, 0 duplicate licences. Active 2,206, Expired 257, Cancelled 235, Suspended 147, Server Locked 18. `npm run registry:probe`
- [x] RAIMS sync job with snapshots, parse-error counts and last-good fallback (Dec 13). `npm run registry:sync`, or in the web service with `REGISTRY_SYNC=on` (off until the owner approves). At most one fetch every 20 hours, failures included. A page with 20% fewer rows than the last good one is treated as broken.
- [x] Real licence verification by RL number: status and expiry (Dec 13). `GET /api/directory/licences/:licenceNo` and a card on the Directory page, credited to the BMET RAIMS public registry
- [x] Licence expiry checking (warn before expiry, block after) (Dec 13). Warning in the last 30 days; an Active licence past its validity date counts as expired
- [x] Change detection between snapshots that triggers the Threat Response Engine (Dec 13). The registry may lower a verified agency and lift only its own suspensions, never an administrator's decision. A licence quoted under a plainly different name is not linked.
- [x] `agencyRegistry.js` returns `official: true`, source and check time for registry matches (Dec 13). Demo agencies (`DEMO-RL-…`) never match and stay `official: false`.
- [ ] Fee rules with source URL, effective date, last-verified date and versions
- [ ] Country-specific migration rules
- [ ] BOESL job circulars imported with source; "matches an official circular" check
- [ ] Data freshness dashboard for every source

**Track B**
- [ ] Collect the latest official fee notices (PDF or link) per destination
- [ ] Collect 5–10 recent BOESL job circulars
- [x] Collect embassy and helpline contacts per destination from official sites *(Dec 15: six destinations, in `client/src/data/officialGuide.js` with source and checked date)*

**Done when:** a real licence status change, simulated against a stored snapshot, triggers the Threat Response Engine end to end.

---

## Phase 3: AI depth (Day 7–10)

- [x] **Voice-assisted Bangla interface:** speech input (bn-BD), Bangla spoken answers, layered on the existing assistant *(Dec 14: browser Web Speech API, no new dependency. A spoken question fills the box to check before sending; the chat says the browser's speech service converts the audio (Google in Chrome). Read-aloud says so when the device has no Bangla voice. Not yet tried on a real phone.)*
- [x] **RAG upgrade:** retrieval over the Phase 2 official sources, citation and date on every answer, in Bangla, Banglish and English *(Dec 14: RL numbers are answered from the BMET RAIMS snapshot, including "not listed: do not pay"; every citation carries its data's date (snapshot, rule effective date, audit date). Fee notices join when Track B supplies them.)*
- [x] **Sensitive data masking:** passport, NID and phone numbers masked before logs, traces and LLM calls *(Dec 14: one shared module; every audit log entry, and so every decision trace, is masked on the way in; the scam check sends Gemini only the masked text. Limit: a document photo goes to Gemini as an image, which cannot be masked; it is sent only after the worker agrees, or the worker types the fields instead.)*
- [x] **Secure document upload:** type and size limits, magic-byte checks, no raw file storage *(already built: 10 MB limit, content checked against the claimed type, files kept in memory only. Dec 14 added an HTTP test: a disguised file is refused, an oversized one gets 413, and no file bytes or paths are stored.)*
- [x] **AI failure fallback:** every AI feature degrades to rules or manual input with a clear message *(document extraction falls back to manual entry, the scam check to the rules alone, voice to typing; the assistant uses no AI. Each has a test and a message in the app.)*
- [x] **Visa and date checks (moved from Phase 1):** extract visa expiry and departure dates, and warn when the visa expires before or soon after departure *(Dec 14: a warning when the visa has expired or expires before departure; a check when it expires within 30 days after departure.)*

**Done when:** each AI feature works with Gemini switched off (fallback) and on, and no unmasked identifiers reach logs or the LLM.

---

## Phase 4: Worker tools (Day 9–11)

- [x] **Complaint evidence pack** (→ SHOTTIKINA 5D, Dec 15): downloadable PDF with findings, decision trace, payment history and the official rules cited
- [x] **Migration debt risk simulator** (→ SHOTTIKINA 5E, Dec 15): loan, interest, salary and living costs to break-even month and debt-trap warnings
- [x] **Personalized safety risk timeline** (→ SHOTTIKINA 5F, Dec 15): upcoming deadlines, expiries and payment risks for the worker's journey
- [x] **Offline safety card** (→ SHOTTIKINA 4): emergency contacts and embassy information available without internet (PWA cache) and printable *(Dec 15: the card on `/guide`)*
- [ ] **Community fraud pattern intelligence** (→ SHOTTIKINA 7, after the hackathon): cluster complaints and ledger reports (shared phone numbers, fee spikes by corridor), labelled as demo data

**Done when:** each tool works on a phone and is reachable from the worker's main screens.

---

## Phase 5: Proof and evaluation (Day 10–13), never cut (→ SHOTTIKINA Phase 6)

- [x] Labeled benchmark: 150–200 messages and about 40 documents, labelled honestly (synthetic, public scam patterns, owner-collected examples) *(Dec 17: 319 messages and 40 papers, all synthetic; no owner-collected examples yet)*
- [x] Precision, recall, F1 and false positive rate for scam and fraud detection *(Dec 17: `benchmark/results.json`, shown on `/method`)*
- [x] Field-level document extraction accuracy *(Dec 17: 225 of 225 printed details on tidy drawn papers; a ceiling)*
- [x] Rule-only vs LLM-only vs hybrid comparison table *(Dec 17)*
- [x] Authorization matrix test: every role against every endpoint, including cross-user access *(Dec 17: `authorizationMatrix.test.js`, 64 routes)*
- [x] Prompt injection test suite *(Dec 11: `promptInjection.test.js`)*
- [x] Journey recovery scenarios: expiry, licence suspension, concurrent requests *(`journeyEngine`, `journeySweep` and `safety.integration` tests)*
- [x] Rate limiting and abuse tests *(`rateLimit` and `publicAccess` tests)*
- [x] Audit log redaction check *(Dec 17: `sensitiveData.test.js`)*
- [x] Decide on database row-level security: per-request user context with the `probashi_app` role, or document API-only access control as the design *(API-only, stated in the README and tested by the authorization matrix)*
- [x] Database backup and recovery steps documented and tried once *(Dec 10: both dumps restored and compared row by row, DEPLOYMENT_RUNBOOK)*
- [x] Second fresh held-out set after the last change *(Dec 18: rules learned job-scam SMS patterns and a small trained model was added (PR #19); frozen at `8402697`, then 80 new messages (`final2`) measured once: hybrid 29/40 caught, 2/40 false alarms)*
- [x] Public copy for judges *(Dec 18: Kaggle dataset `shottikina-scam-benchmark` and notebook, linked from README and HACKATHON_SUBMISSION)*

**Track B**
- [ ] Collect real scam ads and messages (screenshots, personal details hidden)
- [ ] Talk to 3–5 migrant workers, family members or NGO staff; record consented quotes

**Done when:** results are written to a benchmark page with the method and its limits stated plainly.

---

## Phase 6: Submission (Day 13–15)

- [ ] README, architecture diagram and API documentation updated
- [ ] Benchmark results page linked from the README and Devpost
- [ ] Live deployment and demo accounts verified the day before submission
- [ ] 2–3 minute demo video (owner records; script prepared)
- [ ] Devpost page: story, screenshots, links, built-with, honest limits
- [ ] Submitted by December 25, 2026

**Video story:** Rahim pastes a WhatsApp offer and it is flagged as a scam → his offer letter photo shows a fee three times the legal cap → his agency's licence is suspended in the registry and the system freezes his payment and alerts Fatema on its own → the decision trace shows why → he downloads the evidence pack → benchmark table.

---

## Out of scope for the hackathon

- Official BMET or RAIMS API: none exists. We use the public registry page instead.
- Retraining the fraud model on real data: no labelled real data. We measure with the benchmark instead.

## Cut order if time runs short

1. Community fraud pattern intelligence
2. Voice interface
3. Personalized safety risk timeline
4. BOESL circular matching
5. Data freshness dashboard

**Never cut:** Threat Response Engine, Decision Trace, Scam Message Detector, RAIMS licence verification, Phase 5 evaluation, the video.
