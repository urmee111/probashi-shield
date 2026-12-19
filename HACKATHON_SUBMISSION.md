# সত্যি কিনা · ShottiKina · Check the offer. Protect the journey. Keep the evidence.

> Not affiliated with probashishield.com. The API address still carries this project's earlier working name.

Submission draft for **GenHacks Open** on Devpost. Each section below matches a Devpost project field and can be pasted as is. Items marked **Check** depend on GenHacks Open's rules, which this draft could not read automatically. Confirm them on the event's Rules page before you submit.

## Links

| | |
|---|---|
| Live app | https://shottikina.vercel.app/ |
| API health | https://probashi-shield.onrender.com/api/health |
| Source code | https://github.com/urmee111/shottikina |
| How we measure | https://shottikina.vercel.app/method ([data and code](benchmark/README.md)) |
| Kaggle notebook | https://www.kaggle.com/code/nowshinanamikaurmee/shottikina-how-well-does-the-scam-check-work |
| Kaggle dataset | https://www.kaggle.com/datasets/nowshinanamikaurmee/shottikina-scam-benchmark |
| Video | Record a walkthrough of the current build (script below) and add the link here. |

## Try it

The live app runs the current build against a migrated, verified production database (December 10, 2026).

- **One-click demo:** with demo mode on, the login page offers synthetic accounts. Rahim and Karim are workers and Fatema is a family nominee. They share the published password `Password123!` and hold only synthetic data.
- **Your own account:** **Register** always creates a worker account. The role is set on the server.
- **Staff views (admin, caseworker, agency):** these are not public. Give judges a private account through Devpost's testing-instructions field if the event provides one. Otherwise show the staff views in the video. **Check** whether judges must be able to sign in as staff.

## Short pitch

ShottiKina helps Bangladeshi migrant workers spot inconsistencies in a recruitment offer, check recorded fees, and act before handing over money. Workers can follow their migration step by step, protect simulated payments when a clearance lapses, let a family member follow along by consent, and file a complaint they can track.

## Inspiration

Recruitment information can arrive in fragments. An offer letter names one agency, a receipt names another, and the worker has to decide whether to pay before those claims are reconciled. The Labour Force Survey 2024 puts the average cost of migrating above USD 3,500, about ten months of work to recover ([ILO and IOM](https://www.thedailystar.net/opinion/views/news/advancing-safe-fair-and-affordable-labour-migration-4060906)). Investigators accused agencies of charging up to five times the approved Malaysia cost, and in July 2026 the government cancelled 49 licences over it ([TBS](https://www.tbsnews.net/bangladesh/migration/govt-revokes-licences-49-recruiting-agencies-over-malaysia-labour-syndicate)). Many complaints take months to resolve. We wanted the worker to see which claim needs checking, and to keep the evidence without giving up control of who sees it.

## What it does

- **Document forensics.** Reads the employer, agency licence, salary, fee, destination and job title from a photo (Gemini, after the worker agrees) or from manual entry. The worker confirms every extracted field. Versioned rules then compare the documents with each other and with the agency directory: licence holder against agency name, employer, job title, salary range and missing salary clause. Unclear images are never guessed.
- **Cost fairness and pathways.** Rates the fee against the corridor cap as Green, Amber or Red, and shows the rule, its source and its effective date. Finds legal pathways that meet the worker's country, salary and fee constraints. When none exists, it names the conflicting constraints and what to change.
- **Journey orchestrator.** Seven stages, from agency verification to flight, each with a target date and status. A stage starts only with a registry-verified agency. If a clearance lapses after later stages passed, the dependent stages reopen, flight readiness is withdrawn and the next payment milestone is blocked. The worker, the consenting family member and the assigned caseworker are alerted in the app.
- **Agency risk ledger.** Workers report patterns by agency, destination, visa category and concern. Administrators review each report, and every decision is audited. Agencies see only reviewed, aggregate indicators, never the reporters or their narratives. Nobody is labelled a fraud.
- **Scam message check, without an account.** Paste a message in Bangla, Banglish or English. Fixed rules explain each warning sign. Signed-in workers can also ask Gemini, which sees only a masked copy.
- **Licence check, without an account.** Look up an RL number in a daily copy of the BMET RAIMS public registry.
- **Spoken promises.** The worker records what the agent promised. The audit shows where the papers are worse, and an evidence pack puts it all in one printable file.
- **Complaints.** Filed directly or from an audit, with a tracking ID, evidence uploads, caseworker assignment and a timeline.
- **Five roles:** worker, family nominee (read-only, by the worker's invitation), caseworker, agency representative (admin-approved) and administrator. A worker sees only their own records, and attempts to open someone else's are refused and logged.

## How we built it

React, Vite and Tailwind provide a mobile-first web app in Bangla and English, with light and dark themes. Express and PostgreSQL (Supabase) provide authentication, role and ownership checks on every request, transactional workflows, and an append-only audit log. Gemini only reads documents. Deterministic, testable rules make every decision. A source-based assistant answers in Bangla, Banglish and English. Hosting is Vercel (client), Render (API) and Supabase (database).

## Challenges we faced

- Making agency concerns visible without exposing who reported them, and without letting one allegation change the directory.
- Keeping consent, payments and flight readiness consistent when a clearance expires or a worker revokes access between two requests.
- Separating a worker's target dates from the validity of a clearance, so a worker cannot extend a clearance by editing a date.
- An independent audit found that our first row-level-security policies gave no real protection. We removed them rather than claim them; isolation is enforced and tested in the API.

## Accomplishments

- One worker can go from a synthetic suspicious offer to a tracked complaint, keeping a chronological record throughout.
- A clearance lapse reopens the right stages and blocks the right payment, even when the worker is offline.
- Measured, with the weak numbers shown. On 80 invented messages written after we froze the checks, the rules with a small trained model called 20 of 40 scams "High risk" (recall 50%, 95% interval 35–65%) and wrongly flagged 1 of 40 honest ones (precision 95%). With Gemini added, recall was 73% and precision 94%. On the unseen part of a public set of Bangladeshi SMS, job scams caught rose from 3 of 24 to 19 of 24 with no false alarm. Every number can be recomputed from the repository.
- Tested end to end: server tests on PostgreSQL, an authorization matrix of all 64 API routes against every role, a browser test of the full 14-step demo on desktop in English and on mobile in Bangla, automated accessibility checks, and CI on every push.
- The production database was migrated with backups, a staging rehearsal and a dry run, and no existing record changed.

## What we learned

Our first benchmark said the scam rules caught 37 of 40 scams. The same author had written both the rules and the test messages. When Gemini wrote the messages instead, the same rules caught 15 of 40. We improved the rules, froze them, had a new set written and published that result. We did it a second time when we added a trained model, because the first new set had been looked at too often.

The safest thing a system can say may be that the evidence is incomplete. Two documents naming different destinations need the worker to reconcile them before a fee rule can help. Security claims have to be tested: a protection that looks right in code can do nothing in production.

## What's next

- Test the interface with migrant worker organisations.
- Test the scam check on real messages that workers agree to share, and on real papers.
- Verify corridor fee caps against official sources.
- Add email or SMS alerts and a retention policy for evidence.
- Add a reviewed source of agency-to-corridor accreditation.
- Connect to government systems (BMET) once partnerships allow; the API already has seams for this.

## Built with

`react` `vite` `tailwindcss` `node.js` `express` `postgresql` `supabase` `gemini` `playwright` `vercel` `render`

## Responsible design and limits

- **Synthetic data only in the demo.** No real passports or documents are used.
- **Fee caps are sample data.** The caps and salary ranges are historical or synthetic sample values, each shown with its source and date. They are not verified official figures.
- **The scam rules do not carry over.** On EMSCAD (17,880 real, mostly US job adverts) they caught 145 of 866 fraudulent ones. They are written for offers made to Bangladeshi migrant workers.
- **The benchmark is synthetic.** No real scam message sent to a Bangladeshi worker and no real document has been tested, and Gemini wrote the final messages, so its own score may be flattering.
- **Agencies with "Demo" names are invented.** Real licence numbers are checked against a daily copy of the BMET RAIMS public registry. That is a public page, not an official API or a partnership.
- **Not a government body.** ShottiKina never declares a paper finally genuine or fake.
- **The risk score is illustrative.** It comes from a model trained on synthetic cases, and the app labels it that way. It is not a probability.
- **Payments are simulated.** Alerts appear in the app only; there is no email or SMS.
- **Row-level security is not provided.** Access control is server-side and covered by tests.
- **A helper, not a replacement.** ShottiKina supports the worker's own decision and does not replace official verification. The BMET contacts and the helpline are in the [README](README.md#data-sources-and-limits).

## Suggested screenshots

1. Bangla mobile document audit with the licence mismatch, the fee comparison and "Start a complaint".
2. Journey screen with Medical expired, dependent stages reopened and a blocked payment.
3. The family nominee's read-only view and the worker's revoke control.
4. Reviewer queue and the agency's aggregate-only view.
5. Complaint timeline with a tracking ID. Hide invitation codes, emails and passwords in every screenshot.

## Three-minute demo script

| Time | Show |
|---|---|
| 0:00–0:35 | Sign in as Rahim. Load the synthetic Malaysia documents and run the audit: the fee is many times the cap, the licence does not match the agency, and the contract has no salary clause. |
| 0:35–1:05 | Open Pathways with Rahim's constraints. Show a ranked legal option, then an impossible combination and the explanation of what conflicts. |
| 1:05–1:50 | Start a journey with a verified agency, pass Medical and add a payment milestone. Simulate Medical expiring: the stages reopen and the payment is blocked. Show Fatema's alert in a second window. |
| 1:50–2:30 | File a complaint and keep the tracking ID. In the staff view, assign a caseworker and show their alert and the evidence. |
| 2:30–3:00 | As Karim, try to open Rahim's journey: refused. Switch to Bangla. Close with the limits: synthetic data, simulated payments, sample fee caps. |

## Credits and timeline

The original author designed and built ShottiKina. AI assistants helped under the author's direction: OpenAI Codex with the December follow-up, GitHub Copilot with draft safety changes, and Claude Code (Anthropic) with the independent audit, remediation, testing and production migration. Open-source credits and data sources are in the [README](README.md).

**Timeline.** Development started on November 23, 2026, and the current build dates from December 10, 2026. Both fall within the GenHacks Open submission period (November 1 – December 26, 2026).
