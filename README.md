# সত্যি কিনা · ShottiKina

**টাকা দেওয়ার আগে যাচাই, যাত্রার শেষ পর্যন্ত পাশে।** Check the offer. Protect the journey. Keep the evidence.

> Not affiliated with probashishield.com. The API address still carries this project's earlier working name.

ShottiKina helps Bangladeshi migrant workers review recruitment documents, compare migration options, and keep a clear record when something goes wrong. A worker may see a job offer, receipt, and contract from different people, each claiming a different fee, destination, or salary. The app brings those claims together while the worker can still ask questions, pause a planned payment, or seek help. It also gives a trusted person a limited view of the journey when the worker consents.

- **Anyone, without an account,** can check a recruitment message for scam signs, look up a recruiting licence (RL number) in a daily copy of the BMET RAIMS registry, and browse the agency directory. These checks are only counted; the message and the person are not recorded.
- **Workers** can audit documents, compare estimated costs and salaries, track clearances, report suspicious recruitment and file an in-app complaint.
- **Trusted people** can accept a private invitation to see the destination and stage progress of the selected journey.
- **Reviewers and caseworkers** can moderate reports, manage assigned complaints and give workers a visible next step.

**[Live app](https://shottikina.vercel.app/)** · [How we measure](https://shottikina.vercel.app/method) · [GenHacks Open submission and demo script](HACKATHON_SUBMISSION.md) · [Deployment and operations runbook](DEPLOYMENT_RUNBOOK.md)

## From offer to resolution

1. **Audit the documents.** Upload a redacted photo or PDF with permission to send it to Gemini, or enter the information directly. Review and confirm the extracted fields. Versioned rules compare agency licences, destinations, salary clauses and salary amounts. When destinations disagree, the audit waits for clarification before applying a fee cap. A charge above the recorded cap leaves the green band immediately.
2. **Check and report the agency.** Report a listed agency, destination, visa category and pattern. Add up to three redacted evidence files. The moderation queue groups matching reports and records every review decision. The directory, document audit and relevant pathways show community evidence only after staff corroborate reports with evidence from at least two accounts and two distinct file hashes in the same group. The indicator and directory licence status are separate fields.
3. **Find a feasible pathway.** Compare recorded destinations, fees, salary ranges and risk constraints. When the combination fails, the optimizer identifies conflicting inputs and suggests what to change. Start a journey from a recommended pathway.
4. **Protect journey progress.** Track agency verification, medical, police clearance, training, immigration, visa and flight. An expiry sweep reopens dependent stages and revokes flight readiness. Add one planned BDT payment per stage. Approval requires that stage and each prerequisite to pass. Rollback blocks affected simulations, and recovery restores eligibility for fresh approval. The activity history records each change. These are simulations without a payment processor.
5. **Share progress by consent.** The worker invites an email address and privately gives that person a one-time code. The recipient signs in as that email and accepts. The worker can cancel the invitation or revoke accepted access. Future reads reflect revocation immediately. Shared records omit account details, document identifiers, notes, evidence, fees and payment records.
6. **Check a message where it arrives.** Paste a recruitment message, or, signed in, a screenshot that Gemini reads only after you agree, and get the risk level with its reasons. The same check answers in a Telegram chat in Bangla, with the official licence status of any RL number in the message ([setup](DEPLOYMENT_RUNBOOK.md#28a-telegram-bot)). The WhatsApp version is built but waits for Meta business verification. None of them keeps the message.
7. **Track a complaint.** Start a complaint directly or from an audit. The complaint captures a small snapshot of the audit findings. Keep the tracking ID, attach evidence and follow the activity timeline. Admins can assign a caseworker. Staff post progress updates and request information, and a worker can reply. Download the summary and submit it independently to any relevant authority. Complaint statuses describe progress inside ShottiKina.

## Architecture

```mermaid
flowchart TD
    UI[React and Vite web application] --> API[Express API with role and ownership checks]
    API --> OCR[Optional Gemini field extraction]
    OCR --> Confirm[Worker confirmation]
    Confirm --> Rules[Versioned forensics rules and synthetic risk score]
    API --> Pathways[Deterministic pathway optimizer]
    API --> Ledger[Risk ledger and staff moderation]
    Ledger -->|Reviewed aggregates| Rules
    Ledger -->|Reviewed aggregates| Pathways
    Ledger -->|Reviewed aggregates| UI
    Rules -->|Minimal findings snapshot| Cases[Complaints and caseworker workflow]
    API --> Cases
    API --> Journey[Journey stages, consent and simulated milestones]
    Sweep[Expiry sweep] --> Journey
    API --> Guide[Source-based multilingual assistant]
    Rules --> DB[(PostgreSQL private schema)]
    Ledger --> DB
    Journey --> DB
    Cases --> DB
    Pathways --> DB
    Guide --> DB
```

**The LLM reads and explains; deterministic, testable rules decide.** Gemini proposes document fields in a constrained schema. A worker reviews the extraction before the fields can affect a verdict. The risk model weights synthetic inputs and displays the factors that contributed to its score. The score illustrates relative risk and lacks real-world validation. The assistant retrieves scoped records and uses Bangla, Banglish or English templates for fees, agency status, journey progress and verified contact information. This approach also keeps chat messages and case records inside the app.

The web app uses React, Vite, React Router, Tailwind and Base UI. Express uses bcrypt, one-hour JWTs and parameterized `pg` queries. PostgreSQL stores the domain records, evidence and audit events. Optional Gemini OCR is the only model service. The original hosting arrangement uses Vercel, Render and Supabase.

## Run locally

Use Node.js 24, npm and a disposable PostgreSQL 15+ database or an isolated Supabase project. Copy [server/.env.example](server/.env.example) to `server/.env`, set `DATABASE_URL` and a random `JWT_SECRET`, and keep `CLIENT_ORIGINS` aligned with the browser URL. Gemini is optional. Set `DEMO_MODE=true` for a database containing only synthetic data.

```sh
cd server
npm ci
npm run db:init
npm run seed:users    # synthetic demo only, requires DEMO_MODE=true
npm start
```

Copy [client/.env.example](client/.env.example) to `client/.env`. Set `VITE_DEMO_MODE=true` for the matching synthetic API. The default API address is `http://localhost:5000/api`.

```sh
cd client
npm ci
npm run dev
```

Open `http://localhost:5173`. Use **Rahim** to load the synthetic Malaysia document case, **Karim** for a second worker report, and **Fatema** to accept an invitation. Start a new journey from Pathways or Journey. Try the consent workflow in two browser sessions so you can see both sides. The [demo script](HACKATHON_SUBMISSION.md#three-minute-demo-script) gives a full walkthrough.

For staff, create separate private accounts in the app, then assign a role from the database administration console. Replace the example addresses with accounts you control. Sign in again to get credentials for the new role.

```sql
UPDATE probashi_shield.users SET role = 'admin'
WHERE lower(email) = 'reviewer@example.test' AND role = 'worker';

UPDATE probashi_shield.users SET role = 'caseworker'
WHERE lower(email) = 'caseworker@example.test' AND role = 'worker';
```

## Migrate and deploy

1. Back up the target database and apply the schema in staging first. With a migration connection in `DATABASE_URL`, run `npm run db:init -- --schema-only` from `server`. This runs the existing schema and [safety migration](server/db/safety.sql) in a transaction with an advisory lock. It adds tables and updates the role constraint without seeding fixtures. Existing journeys remain private until the worker issues a new, explicit invitation. On Supabase keep `probashi_shield` out of the Data API's exposed schemas. Use the session pooler or direct connection as appropriate and keep TLS certificate verification enabled. [Supabase connections](https://supabase.com/docs/guides/database/connecting-to-postgres)
2. Set the Render root to `server`, build command to `npm ci`, start command to `npm start`, Node to 24 and health check to `/api/health`. Configure `DATABASE_URL`, `JWT_SECRET`, `CLIENT_ORIGINS` and optionally `GEMINI_API_KEY`. Render supplies `PORT`. Configure `TRUST_PROXY_HOPS` only after verifying your actual proxy chain. The expiry sweep runs in the API process and resumes after restarts. [Render Express setup](https://render.com/docs/deploy-node-express-app)
3. Set the Vercel root to `client`, framework to Vite, output to `dist` and `VITE_API_URL` to the Render URL followed by `/api`. The [SPA rewrite](client/vercel.json) allows direct visits to complaint and sharing URLs. Set both demo flags only for a separate synthetic environment. [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)
4. On staging verify sign-in, document audit, report review, case assignment, invitation revocation and an expiry rollback. Check that the hosted app's origin is allowed and an invited user only sees the shared projection. Rotate the signing secret if retiring the old deployment or known shared credentials. Keep recovery builds on the consent-enforcing API when reusing the same database.

The [live app](https://shottikina.vercel.app/) and its [API health endpoint](https://probashi-shield.onrender.com/api/health) run the current `main`. The production database was migrated and verified on December 10, 2026 ([record](DEPLOYMENT_RUNBOOK.md#production-migration-record--december-10-2026)).

## How well the checks work

We measured the checks on labelled, **invented** messages and papers. The data, the code and every limit are in [benchmark/](benchmark/README.md). `node benchmark/run.js` recomputes the numbers without a key, and a server test fails if a published number differs. The same data is on Kaggle as a [dataset](https://www.kaggle.com/datasets/nowshinanamikaurmee/shottikina-scam-benchmark), with a [notebook](https://www.kaggle.com/code/nowshinanamikaurmee/shottikina-how-well-does-the-scam-check-work) that recomputes the headline table there.

The result is from 80 new messages (40 scams, 40 honest) that Gemini wrote on December 18, after the rules and the trained model were frozen (commit `8402697`), measured once. A message counts as flagged only at "High risk".

| Who checks | Precision | Recall (95% interval) | F1 | Honest messages wrongly flagged |
| --- | --- | --- | --- | --- |
| Rules of December 17 | 94% | 40% (26–55%) | 0.56 | 1 of 40 |
| Rules and the small trained model (what visitors get) | 95% | 50% (35–65%) | 0.66 | 1 of 40 |
| Gemini alone (not used in the app) | 93% | 98% (87–100%) | 0.95 | 3 of 40 |
| Rules, trained model and Gemini (signed in, with consent) | 94% | 73% (57–84%) | 0.82 | 2 of 40 |

- **What changed on December 18.** The rules learned the job-scam patterns of Bangladeshi SMS ("daily salary", "work from home", "your CV is selected" with a WhatsApp link) from the training part of a public set of 7,005 Bangla, Banglish and English SMS (MIT licence). A small logistic-regression model, trained in plain Node on the same part, now gives a second opinion; like Gemini it never makes a message high risk on its own. On that set's unseen part, job scams marked "High risk" rose from 3 of 24 to 19 of 24 with 0 of 13 honest job messages flagged, and scams with no warning at all fell from 317 of 561 to 7.
- **What the trained model alone adds** (same checks, only its sign removed): rules 16 → 20 of 40 on `final2` with no extra false alarm; rules and Gemini 20 → 29 of 40, false alarms 1 → 2; SMS job scams 15 → 19 of 24. Details in [benchmark/](benchmark/README.md#the-trained-model).
- **"Be careful" now means something** (issue #21). A missing licence number alone no longer gives "Be careful"; it is still shown, and with any other sign it still counts. Chosen on `dev`, `round2` and the SMS validation split, then measured once: honest messages marked "Be careful" on `final2` fell from 28 to 7 of 40 (27 to 9 with Gemini), honest SMS from 216 to 118 of 840. "High risk" did not change. The cost: with the rules alone, scams that got no warning at all rose from 2 to 5 of 40 (2 with Gemini, unchanged).
- **Weakest in Bangla.** By language the rules and model caught 4 of 14 Bangla scams, 5 of 13 Banglish and 11 of 13 English. Many of the Bangla scams that got through read like ordinary job adverts with a phone number.
- Gemini wrote these messages, so its own score is probably flattering. It catches far more than the rules; letting it count more is a decision for a test on real messages.
- An earlier set of 80 (`final`) was used while choosing how the model counts, so it is no longer a clean test; its numbers are in [benchmark/](benchmark/README.md).
- Gemini read all 225 printed details on 40 drawn papers, and the audit gave exactly the expected warnings in all 20 cases. The papers are tidy, so this is a ceiling, not a forecast for crumpled or handwritten ones.
- Outside comparison: on 17,880 real, mostly US job adverts (EMSCAD) the checks caught only 145 of 866 fraudulent ones and wrongly flagged 1,259 of 17,014 genuine ones. They fit offers made to Bangladeshi migrant workers, not job adverts in general.
- No real scam message sent to a Bangladeshi worker, and no real document, has been tested yet.

## Test results

| Check | Latest result (December 15–17, 2026, unless a date is given) |
| --- | --- |
| Server `npm test` with `REQUIRE_DB_TESTS=true` and a disposable PostgreSQL | Unit, migration (fresh, November upgrade, idempotency, rollback), benchmark, rate-limit and HTTP integration tests, the last running as the row-only `probashi_app` role. An authorization matrix calls all 64 API routes as each role, as another user of the same role and without signing in; a route missing from it fails the suite |
| Client `npm run lint` | 0 errors, 19 warnings (React hook and Fast Refresh patterns) |
| Client `npm run build` | Production build passed |
| Browser `npm run test:e2e` (Playwright, installed Chrome) | The 14-step proposal demo and the public pages, on desktop in English with the light theme and on a Pixel 7 viewport in Bangla with the dark theme |
| Accessibility (axe, WCAG 2 A/AA) during the browser run | No serious or critical violations on the scanned pages in either project. The suite fails on any serious or critical violation. axe is automated: it does not replace a manual screen-reader or real-device check |
| `npm audit` (client and server) | December 17, 2026: client 0. Server 2 moderate, both in `nodemon` (a development tool the live server does not run) |
| Hosted deployment | Live app and API respond. Production database migrated with backups, a staging rehearsal and a dry run; existing records unchanged; 28 live workflow checks passed on December 10, 2026 |
| GitHub CI | Client, server (PostgreSQL) and browser jobs pass |

For the complete run, create a disposable loopback PostgreSQL database called `probashi_shield_test` and set `SAFETY_TEST_DATABASE_URL` before `npm test` (server) or `npm run test:e2e` (client). Tests refuse any other host or database name; with `REQUIRE_DB_TESTS=true` a missing database fails instead of skipping. CI runs the same suites against a `postgres:16` service. The decision tests also cover unavailable Gemini credentials, a mismatched file signature, conflicting document destinations, exact fee boundaries and assistant retrieval failure.

## Trust, privacy and impact

- Workers control access to their records. Sharing uses hashed, single-use codes with a two-day acceptance window. PostgreSQL row locks serialize invitations, revocation, case transitions, evidence limits and milestone approval. The legacy nominee field no longer grants access.
- Caseworkers see assigned cases, and administrators moderate reports and assign cases. Reports have five submissions per account per day and one report for the same group per 24 hours. Evidence is delivered as an authenticated attachment with file type and size checks. Workers can remove their files. If corroborated report evidence is withdrawn, the report returns to review and any dependent community indicator is recalculated.
- Any `@demo.com` account is refused administrator, caseworker and agency roles, and a privileged account using the published demo password cannot sign in. Synthetic worker accounts and the manual expiry button require a demo API. The old reset utility requires two explicit flags and clears synthetic activity, so use it only in a disposable database.
- Workers can check inconsistencies before paying, keep their evidence together and see who has access. These outcomes are shown in the demo. Impact on recruitment losses and complaint resolution time has yet to be measured.

## Data sources and limits

- Bangladesh's published migration law provides the regulatory context for prescribed costs. The seeded Malaysia `78,990 BDT` cap is the maximum the government set in July 2022 ([The Daily Star](https://www.thedailystar.net/nrb/migration/news/govt-sets-tk-78990-max-migration-cost-bangladesh-workers-going-malaysia-3066141)); on December 19, 2026 we found no newer official figure. Other corridor values, agency records and salaries are synthetic. Confirm current costs, eligibility and routes with the relevant authority. [Bangladesh Laws](https://bdlaws.minlaw.gov.bd/act-1131/chapter-1809.html)
- What migration really costs: the Labour Force Survey 2024 puts the average above USD 3,500 (Tk 462,000), about ten months of work to recover (ILO and IOM country heads in [The Daily Star](https://www.thedailystar.net/opinion/views/news/advancing-safe-fair-and-affordable-labour-migration-4060906), December 2025).
- On July 19–20, 2026 the government cancelled 49 recruiting licences over the Malaysia syndicate case, in which agencies were accused of charging up to five times the approved cost ([TBS](https://www.tbsnews.net/bangladesh/migration/govt-revokes-licences-49-recruiting-agencies-over-malaysia-labour-syndicate), [Prothom Alo](https://en.prothomalo.com/amp/story/bangladesh/7x5516wlwz)). The news gives names, not licence numbers. On December 19 we matched 42 of the 49 names to the official registry and all 42 show as cancelled, on the live licence check too; 7 names could not be matched with confidence.
- The expatriate helpline `16135` comes from the Bangladesh Ministry of Expatriates’ Welfare and Overseas Employment. [Ministry helpline](https://probashi.gov.bd/pages/static-pages/694032d735ce18e1c056340d)
- The guide's official links and embassy numbers are in [officialGuide.js](client/src/data/officialGuide.js), each with the official page it was read on and the date. They are checked by hand, so re-check them before relying on an old date. The page and its safety card open without internet after the first visit; only the app's own files are kept on the device.
- Licence answers for real RL numbers come from a copy of the [BMET RAIMS public registry](https://raims.oep.gov.bd/agencies), fetched at most once a day, with the date of the copy shown. It is a copy of a public page, not an official API. The agencies listed in the in-app directory under "Demo" names are invented. Confirm an agency's status with BMET. [BMET agency resources](https://bmet.gov.bd/pages/files/6922dab9933eb65569e06392)
- Retention of identity documents is a warning sign included in the ILO indicators. [ILO indicators of forced labour](https://www.ilo.org/publications/ilo-indicators-forced-labour-1)
- Tenant isolation is enforced by the API: roles, record ownership, caseworker assignment, nominee consent and the agency scope are checked on every request, and every token is re-checked against the current account. The database has **no row-level security**. Policies added in an earlier draft were removed because the API connects as the table owner, which bypasses them. The API can run as a row-only `probashi_app` role (no schema changes; insert and read only on the append-only audit log). That limits what a compromised API could change, but it does not isolate one worker's rows from another's. Agency staff become representatives only after an administrator reviews and records how they were confirmed; that is a ShottiKina decision, not a government verification. Remaining operational gaps include malware scanning, a retention policy for case and audit records, verified email delivery, and external complaint or payment integrations. Attachment samples and descriptions should have identifiers redacted. Public launch with sensitive evidence requires those operational controls and a privacy review.
- The optimizer pairs eligible corridors with directory agencies. It has no verified agency-to-corridor accreditation feed. Case progress, nominee updates and alerts are in-app. The in-process sweep runs only while the API is awake; `npm run sweep` lets an external scheduler run it (a paid Render cron job, for example). Request rate limits are per instance, except for the database-backed report and complaint quotas.
- Journey rollback updates reach workers and consenting nominees. The caseworker assigned to each of the worker's open complaints gets an inbox notification for each rollback and recovery. Workers set target dates for open stages; those are separate from clearance validity, which only the stage rules (or an audited administrator override) decide. All alerts are in-app; there is no email or SMS delivery.

The product starts with Bangladesh. A deployment for another sending country would need local authoritative rules, agency verification, language templates, currency support and the right complaint channels. The stage graph and scoped consent model can be reused after those changes.

## Development timeline and credits

- **November 23–27, 2026** · The visible Git history records the original web app, document forensics, synthetic risk model, pathway optimizer, journey rollback, assistant, admin tools and deployment documentation.
- **December 10, 2026 in Dhaka** · The follow-up adds the ledger, complaints, caseworker workflows, explicit consent, payment milestones and safety hardening. It then added an independent security audit, remediation, an end-to-end browser test suite, CI and the production database migration.

Credit to the original project author and the open-source dependencies declared in `client/package.json` and `server/package.json`. Gemini is used for opt-in document extraction. AI assistants contributed under the author's direction:

- **OpenAI Codex** assisted with the December follow-up implementation, tests and submission draft (commits `fc76faf` to `caec092`).
- **GitHub Copilot** drafted further safety changes: target dates, an agency view and RLS policies. They were preserved unreviewed in checkpoint `52bb76a`. The audit found several defects in them, which have since been fixed.
- **Claude Code** (Anthropic) carried out the independent security audit, the remediation, the browser tests and CI, and the production database migration (merged in PR #6).
