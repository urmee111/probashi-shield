# ProbashiShield · Check the offer. Protect the journey. Keep the evidence.

Submission draft for **GenHacks Open** on Devpost. Each section below matches a Devpost project field and can be pasted as is. Items marked **Check** depend on GenHacks Open's rules, which this draft could not read automatically. Confirm them on the event's Rules page before you submit.

## Links

| | |
|---|---|
| Live app | https://probashi-shield-two.vercel.app/ |
| API health | https://probashi-shield.onrender.com/api/health |
| Source code | https://github.com/urmee111/probashi-shield |
| Video | Record a new walkthrough of the current build (script below). The [earlier video](https://www.youtube.com/watch?v=qk1U-5-u_j8) shows the November build. |

## Try it

The live app runs the current build against a migrated, verified production database (December 10, 2026).

- **One-click demo:** with demo mode on, the login page offers synthetic accounts. Rahim and Karim are workers and Fatema is a family nominee. They share the published password `Password123!` and hold only synthetic data.
- **Your own account:** **Register** always creates a worker account. The role is set on the server.
- **Staff views (admin, caseworker, agency):** these are not public. Give judges a private account through Devpost's testing-instructions field if the event provides one. Otherwise show the staff views in the video. **Check** whether judges must be able to sign in as staff.

## Short pitch

ProbashiShield helps Bangladeshi migrant workers spot inconsistencies in a recruitment offer, check recorded fees, and act before handing over money. Workers can follow their migration step by step, protect simulated payments when a clearance lapses, let a family member follow along by consent, and file a complaint they can track.

## Inspiration

Recruitment information can arrive in fragments. An offer letter names one agency, a receipt names another, and the worker has to decide whether to pay before those claims are reconciled. Investigators have reported fees of up to five times the approved Malaysia cost, and many complaints take months to resolve. We wanted the worker to see which claim needs checking, and to keep the evidence without giving up control of who sees it.

## What it does

- **Document forensics.** Reads the employer, agency licence, salary, fee, destination and job title from a photo (Gemini, after the worker agrees) or from manual entry. The worker confirms every extracted field. Versioned rules then compare the documents with each other and with the agency directory: licence holder against agency name, employer, job title, salary range and missing salary clause. Unclear images are never guessed.
- **Cost fairness and pathways.** Rates the fee against the corridor cap as Green, Amber or Red, and shows the rule, its source and its effective date. Finds legal pathways that meet the worker's country, salary and fee constraints. When none exists, it names the conflicting constraints and what to change.
- **Journey orchestrator.** Seven stages, from agency verification to flight, each with a target date and status. A stage starts only with a registry-verified agency. If a clearance lapses after later stages passed, the dependent stages reopen, flight readiness is withdrawn and the next payment milestone is blocked. The worker, the consenting family member and the assigned caseworker are alerted in the app.
- **Agency risk ledger.** Workers report patterns by agency, destination, visa category and concern. Administrators review each report, and every decision is audited. Agencies see only reviewed, aggregate indicators, never the reporters or their narratives. Nobody is labelled a fraud.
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
- Tested end to end: 86 server tests on PostgreSQL, a browser test of the full 14-step demo on desktop in English and on mobile in Bangla, automated accessibility checks with no violations, and green CI.
- The production database was migrated with backups, a staging rehearsal and a dry run, and no existing record changed.

## What we learned

The safest thing a system can say may be that the evidence is incomplete. Two documents naming different destinations need the worker to reconcile them before a fee rule can help. Security claims have to be tested: a protection that looks right in code can do nothing in production.

## What's next

- Test the interface with migrant worker organisations.
- Verify corridor fee caps against official sources.
- Add email or SMS alerts and a retention policy for evidence.
- Add a reviewed source of agency-to-corridor accreditation.
- Connect to government systems (BMET) once partnerships allow; the API already has seams for this.

## Built with

`react` `vite` `tailwindcss` `node.js` `express` `postgresql` `supabase` `gemini` `playwright` `vercel` `render`

## Responsible design and limits

- **Synthetic data only in the demo.** No real passports or documents are used.
- **Fee caps are sample data.** The caps and salary ranges are historical or synthetic sample values, each shown with its source and date. They are not verified official figures.
- **The directory is a seeded demonstration dataset.** It has no live BMET connection.
- **The risk score is illustrative.** It comes from a model trained on synthetic cases, and the app labels it that way. It is not a probability.
- **Payments are simulated.** Alerts appear in the app only; there is no email or SMS.
- **Row-level security is not provided.** Access control is server-side and covered by tests.
- **A helper, not a replacement.** ProbashiShield supports the worker's own decision and does not replace official verification. The BMET contacts and the helpline are in the [README](README.md#data-sources-and-limits).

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

The original author designed and built ProbashiShield. AI assistants helped under the author's direction: OpenAI Codex with the December follow-up, GitHub Copilot with draft safety changes, and Claude Code (Anthropic) with the independent audit, remediation, testing and production migration. Open-source credits and data sources are in the [README](README.md).

**Check — prior work.** The project started on November 23, 2026 as a proposal for Hack the Vibe 2026 (challenges A02 and A07), and was extended through December 10, 2026. Disclose this on Devpost, and confirm that GenHacks Open accepts projects started before its submission period. If it does not, submit only the work that its rules allow.
