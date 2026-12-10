# ProbashiShield · Check the offer. Protect the journey. Keep the evidence.

## Short pitch

ProbashiShield helps Bangladeshi migrant workers spot inconsistencies in a recruitment offer, check recorded fees, and act before handing over money. Workers can record a concern, see reviewed community evidence, protect a simulated payment when a clearance lapses, and track a complaint they can take to the relevant authority.

## Inspiration

Recruitment information can arrive in fragments. An offer letter names one agency, a receipt names another, and the worker has to decide whether to pay before those claims are reconciled. We wanted the worker to see which claim needs checking and have a place to keep the evidence without giving up control of who sees it.

## What it does

- Compares a worker’s confirmed offer, receipt and contract against documented rules and the app’s agency directory.
- Lets workers raise a concern privately. Reviewers group reports by agency, destination, visa category and pattern, and corroborated evidence can appear alongside a directory listing.
- Finds feasible pathways under the worker’s fee, salary and risk constraints and explains which combination failed when there is a conflict.
- Tracks a seven-stage journey. Agency verification comes from the directory, not from the worker. Dependent stages reopen when a clearance lapses, affected simulated payments lose their approval, and the consenting family member and the caseworker on the worker's open complaint are alerted in the app.
- Lets a worker grant and revoke read-only access for one journey and file a complaint directly or from the document audit.

## How we built it

React, Vite and Tailwind provide the Bangla and English web UI. Express and PostgreSQL provide authentication, role and ownership checks, transactional workflows and audit events. Gemini optionally reads document fields. Workers confirm each extraction before the rule engine uses it. The assistant returns source-based explanations in Bangla, Banglish and English. Vercel, Render and Supabase are the original hosting stack.

## Challenges we faced

We had to make agency concerns visible without exposing the person who reported them or letting one allegation change the directory. We also had to keep consent and simulated approvals consistent when a clearance expires or a worker revokes access between requests. We use a separate moderation record, a small shared data projection and a locked journey transaction for eligibility decisions.

## Accomplishments

A worker can go from a synthetic suspicious offer to a reviewable complaint while preserving a chronological account of what happened. The application can show reviewer-confirmed patterns without publishing reporter identities. Family members can accept and lose access through a workflow the worker controls. The scheduled expiry sweep can block an affected approval even when the worker is offline.

## What we learned

The safest thing a system can say may be that the available evidence is incomplete. Two documents that name different destinations need a worker to reconcile them before a fee rule can help. We learned to present report review, directory status, model scores and official citations in ways a reviewer can verify individually.

## What's next

Work with migrant worker organizations to test the interface, verify current corridor data, design retention and escalation workflows, and measure where workers can act earlier. Add a reviewed source of agency-to-corridor accreditation, a verified agency portal and jurisdiction-specific referral options as partnerships become available.

## Safety benefit and responsible design

**Example outcome.** In a synthetic Malaysia case, an offer and receipt name different licences, and the quoted `450,000 BDT` exceeds the recorded historical cap. The worker can document the discrepancy and create a tracked complaint with the audit findings. If medical clearance later expires, the affected simulated payment is blocked and the worker can see which requirement must be completed.

**Limitations.** The fee dataset mixes historical and synthetic records, and predictions are based on synthetic examples. Complaints remain in the app until the worker takes the summary to an authority. Payment approval is a simulation. Forensics uses redacted synthetic files in the demo. The verified helpline and directions to BMET are in the [README](README.md#data-sources-and-limits).

## Suggested screenshots

1. A Bangla mobile document audit with the conflicting licence, recorded fee comparison and “Start a complaint” action.
2. A reviewer’s evidence queue beside a public directory entry showing a corroborated community indicator.
3. The journey screen with Medical expired, a blocked simulated payment and a separate earlier eligible or approved stage.
4. The trusted person’s limited view and the worker’s revoke control. Hide invitation codes, passwords and email addresses.
5. The complaint timeline with tracking ID and summary download controls using a synthetic complaint.

## Three-minute demo

Before recording, set up the [isolated synthetic demo](README.md#run-locally). Create private admin and caseworker accounts. Prepare two redacted reports on Demo Padma for Malaysia with the same visa category and concern, distinct test attachments and one review already recorded. Start a worker journey and pass Agency Verification and Medical. Set up a planned Medical milestone and an accepted invitation for Fatema using a separate browser session.

| Time | Show |
| --- | --- |
| 0:00–0:40 | Sign in as Rahim. Load the synthetic Malaysia documents and run the audit. Show the licence discrepancy and historical fee source. |
| 0:40–1:10 | Show how the directory indicates reviewed evidence after the moderator corroborates the second matching report. Open Pathways and show the same indicator on that agency’s Malaysia route. |
| 1:10–1:55 | Show the Medical payment milestone and simulate expiry. The milestone blocks. Revalidate Medical and show that approval is eligible again. Refresh Fatema’s view, then revoke access and show the journey disappear. |
| 1:55–2:40 | Start a complaint from the audit and capture its tracking ID. In the staff view, assign it and request more information. Return to the worker’s timeline, reply and download the summary. |
| 2:40–3:00 | Switch to Bangla. Close with what the worker can do earlier and the limits of simulated payments and historical fee data. |

## Devpost draft, credits and timing

The [source repository](https://github.com/urmee111/probashi-shield), [setup instructions](README.md#run-locally) and [implementation record](PROGRESS.md) document the project. The public hosting links currently point to the November revision, which still exposes a published demo administrator login. Close it with [DEPLOYMENT_RUNBOOK.md](DEPLOYMENT_RUNBOOK.md) Part 1 before sharing any hosted link. Use a staging link or a recorded walkthrough of the locally verified December revision when the organizer permits. Add the actual contributor names and screenshots to the Devpost form. The prior demo video shows the November build. [Historical walkthrough](https://www.youtube.com/watch?v=qk1U-5-u_j8)

Credit the original project author, React and its UI ecosystem, Node and Express dependencies, Postgres, and Gemini for opt-in extraction. AI assistants helped under the author's direction: OpenAI Codex with the December follow-up, GitHub Copilot with draft safety changes, and Claude Code (Anthropic) with the independent audit and remediation. Source and data credits are in the [README](README.md).

The baseline commits date from November 23–27 and the follow-up commits date from December 10 in Dhaka. Devpost’s schedule shows December 10 at 4:00 a.m. Dhaka time as the submission cutoff. The rules prose separately gives a November 22 Eastern build-window end. This draft discloses those dates without claiming either development period as event-window work. Confirm eligibility with the organizer before presenting it as a competing entry. [Devpost schedule](https://safespace-hacks.devpost.com/details/dates) · [Rules](https://safespace-hacks.devpost.com/rules)
