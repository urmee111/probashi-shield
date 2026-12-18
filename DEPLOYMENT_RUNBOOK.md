# ShottiKina — Operations and Deployment Runbook

**Who this is for:** the project owner, or whoever operates the Supabase, Render and Vercel accounts.
**Last verified:** December 10, 2026, against branch `fix/security-and-proposal-completion`.

The production database was migrated on December 10, 2026; see the [production migration record](#production-migration-record--december-10-2026) at the end. Every other production step still needs the owner's decision. Commands marked **production** change live systems.

**Live state (December 10, 2026).** Render and Vercel serve `main` at `b7c8416` (PR #6), and the production database is migrated to match. The deployed code refuses the published `admin@demo.com` login. The password is still in public Git history (`648749b`), so it must never protect a privileged account. Parts 1 and 2 remain the reference procedure; the record at the end shows what was actually done.

---

## Part 1 — Close the public administrator exposure (do this first; no deployment needed)

Order matters. Rotating `JWT_SECRET` is the only way to end administrator sessions that are already open: the November API does not re-check the database on each request, so demoting the account alone leaves its tokens working for up to an hour.

### 1.1 Take a backup

From a trusted machine with PostgreSQL client tools at least as new as the Supabase server (check **Settings → Infrastructure** for the version):

```bash
# DATABASE_URL: Supabase → Connect → Session pooler. Keep it out of shell history and out of the repository.
pg_dump "$DATABASE_URL" --schema=probashi_shield --format=custom --file=probashi-$(date +%Y%m%d-%H%M).dump
pg_restore --list probashi-*.dump | head   # confirms the file is readable
```

Store the file somewhere private. It contains password hashes and any worker data.

### 1.2 List every privileged or published account

**Production, read-only.** In the Supabase SQL editor:

```sql
SELECT id, email, role, created_at
FROM probashi_shield.users
WHERE role <> 'worker' OR lower(email) LIKE '%@demo.com'
ORDER BY role, id;
```

Expect `admin@demo.com` (admin) and possibly `rahim@demo.com`, `karim@demo.com` and `fatema@demo.com`, which share the published password. Treat every row with role `admin`, `caseworker` or `agency` as privileged. Note the id of `admin@demo.com` for 1.5.

### 1.3 Disable the public administrator

**Production, writes.** Do not delete the row: deleting it would erase who did what in the audit log. Demote it and replace its password hash with a marker that can never match:

```sql
BEGIN;
UPDATE probashi_shield.users
SET role = 'worker', password_hash = '!disabled'
WHERE lower(email) = 'admin@demo.com'
RETURNING id, email, role;
-- Check that exactly one row was returned, then:
COMMIT;
```

Use the short marker `'!disabled'` exactly. A 60-character marker makes the login code throw a server error instead of refusing the password.

Repeat for any other privileged account from 1.2 whose password was ever published or shared. If a real operator needs administrator access, create a new account with a long unique password and grant the role in SQL: `UPDATE probashi_shield.users SET role = 'admin' WHERE lower(email) = '<their email>';`.

If the production database holds **any real person's data**, also disable the three worker and nominee demo accounts the same way, and move judging to the isolated environment in 1.7.

### 1.4 Rotate `JWT_SECRET` on Render

1. Generate a new secret locally: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
2. Render → the API service → **Environment** → edit `JWT_SECRET` → paste → save.
3. Redeploy **the same commit**. Open **Events** and confirm the deployed commit is still `648749b`. If auto-deploy could pick up a newer commit on `main`, use **Manual Deploy → Deploy a specific commit** with `648749b`.

Every signed-in user is signed out, which is intended.

**Verify:**

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<api-host>/api/auth/login \
  -H 'content-type: application/json' -d '{"email":"admin@demo.com","password":"Password123!"}'
# expect 401
```

An old token copied from a browser before the rotation should also get 401 from `GET /api/auth/me`.

**After this branch is deployed,** one account's sessions can be ended without rotating the secret for everyone. Each request checks the token against the account, so a changed role or email ends that account's sessions immediately. To end every session of an account while keeping its role, run `UPDATE probashi_shield.users SET session_version = session_version + 1 WHERE lower(email) = '<email>';`. Signing out in the app revokes that browser's token on the server. Tokens issued by the November build carry no session data. They are not revoked by sign-out, but they still fail on a role or email change and expire within the hour.

### 1.5 Review what the public administrator did

**Production, read-only.** Replace `:admin_id` with the id from 1.2.

```sql
-- Every write the account made. The November API records corridor edits, document deletions,
-- journey creation and step changes, but not reads.
SELECT created_at, action, entity_type, entity_id, target_user_id, details
FROM probashi_shield.audit_logs
WHERE actor_id = :admin_id
ORDER BY created_at;

-- Fee caps compared with the seeded values (server/db/seed.sql).
SELECT c.country, c.max_legal_fee_bdt, s.seeded, c.max_legal_fee_bdt IS DISTINCT FROM s.seeded AS changed
FROM probashi_shield.corridors c
LEFT JOIN (VALUES ('MY', 78990.00), ('KH', NULL), ('SA', 150000.00), ('AE', 125000.00),
                  ('QA', 110000.00), ('SG', 95000.00)) AS s(code, seeded) ON s.code = c.country_code
ORDER BY c.country;
```

- **`CORRIDOR_RULE_UPDATED`:** the `details` column holds the before and after values. Restore any value you did not change yourself with `UPDATE probashi_shield.corridors SET max_legal_fee_bdt = <value> WHERE country_code = '<code>';`.
- **`DOCUMENT_DELETED`:** the document row is gone. Recover it from a Supabase backup if it mattered.
- **What this cannot show:** the November API does not log reads. You cannot rule out that someone viewed worker documents or the audit log through the administrator account. If real people's data was ever in this database, treat that as a possible exposure and get advice on any notification duty.

### 1.6 Remove the published credentials

On `main`, delete the administrator row from the README's test-account table. The rotation in 1.3 and 1.4 already makes the credentials useless; this stops the confusion. **Pushing to `main` needs your approval.** Git history will still contain the old text, which is harmless once the account is disabled.

The November login page also has a one-click administrator button. After 1.3 it simply fails. It disappears when the client is redeployed from this branch (Part 2).

### 1.7 Provide an isolated judging environment

Never let judges use the production database.

1. Create a **new** Supabase project for judging, with synthetic data only.
2. Deploy a second Render service and a Vercel preview, using the variables in §2.8 with `DEMO_MODE=true` and `VITE_DEMO_MODE=true`.
3. Initialize it from `server/` with `DATABASE_URL` set to the judging database:
   ```bash
   npm run db:init                     # schema and synthetic directory
   DEMO_MODE=true npm run seed:users   # creates only the worker and nominee demo accounts
   DEMO_MODE=true ALLOW_DEMO_RESET=true npm run demo:reset   # prepares the rollback scenario
   ```
4. If judges must see the administrator screens, create one administrator per judge with a long random password, send it privately, and disable the account after judging (1.3). The code on this branch refuses any `@demo.com` email for privileged roles, and refuses sign-in to any privileged account whose password is the published demo password.

### 1.8 Done when

- [ ] `admin@demo.com` with `Password123!` returns 401.
- [ ] A token from before the rotation returns 401.
- [ ] Audit log reviewed; corridor values match the seeds or a known edit.
- [ ] No privileged account uses a published or shared password.
- [ ] README on `main` no longer lists administrator credentials (needs a push).

---

## Part 2 — Deploy this branch (staging first)

### 2.1 Preconditions

- [ ] Part 1 complete.
- [ ] CI is green on GitHub for the branch. This needs your approval to push: the workflow has not yet run on GitHub.
- [ ] You approved merging the branch into `main`.

### 2.2 What the migration does

`npm run db:init -- --schema-only` runs `schema.sql` then `safety.sql` in one transaction. A failure changes nothing. The migration is additive:

- New tables for risk reports, complaints, evidence, nominee consent, payment milestones and agency accounts.
- Three new nullable `journey_steps` columns.
- A widened role constraint.
- Removal of the policies created by commit `52bb76a`, if present.
- Revocation of Supabase's `anon` and `authenticated` roles from the private schema.
- An append-only trigger on `audit_logs`: rows can be added and read, never edited or deleted. Deleting a user still nulls their id in old entries. A database owner can drop the trigger, so it protects against the application and against mistakes, not against the owner.
- Row-only grants for a `probashi_app` role, if one exists (§2.5a).
- Existing records are kept.

The automated test upgrades the November production schema and checks that every record survives and that the result is identical to a fresh install.

**Verified:** the November API (`648749b`) still works on a migrated database. Sign-in, journeys, rollback, documents, pathways and admin screens were all exercised on December 10, 2026. So the migration can go first, and rolling back the API alone needs no database restore.

### 2.3 Staging database

1. Create a staging Supabase project.
2. Load data into it. If production holds only synthetic data, restore the backup from 1.1:
   ```bash
   pg_restore --no-owner --no-privileges --dbname="$STAGING_DATABASE_URL" probashi-YYYYMMDD-HHMM.dump
   ```
   If production holds real people's data, do **not** copy it. Initialize staging with synthetic data as in 1.7.
3. Record row counts before migrating:
   ```sql
   SELECT 'users', count(*) FROM probashi_shield.users UNION ALL
   SELECT 'documents', count(*) FROM probashi_shield.documents UNION ALL
   SELECT 'journeys', count(*) FROM probashi_shield.journeys UNION ALL
   SELECT 'journey_steps', count(*) FROM probashi_shield.journey_steps UNION ALL
   SELECT 'audit_logs', count(*) FROM probashi_shield.audit_logs;
   ```

### 2.4 Migrate staging

From `server/` on the branch, with `DATABASE_URL` set to staging:

```bash
npm ci
npm run db:init -- --schema-only
npm run db:init -- --schema-only   # a second run must also succeed and change nothing
```

Then check:

```sql
-- Same counts as 2.3.
SELECT count(*) FROM pg_policies WHERE schemaname = 'probashi_shield';   -- expect 0
SELECT column_name FROM information_schema.columns
WHERE table_schema = 'probashi_shield' AND table_name = 'journey_steps'
  AND column_name IN ('due_at', 'overdue_alerted_for', 'validity_override_reason');      -- expect 3 rows
SELECT tgname FROM pg_trigger
WHERE tgrelid = 'probashi_shield.audit_logs'::regclass AND NOT tgisinternal;             -- expect 2 rows
SELECT file, sha256, last_applied_at FROM probashi_shield.schema_migrations;               -- record these hashes
```

Compare the recorded hashes with `git show <commit>:server/db/schema.sql | sha256sum` and the same for `safety.sql`, where `<commit>` is the deployed commit. Hashes use Git's LF line endings. If they match, the database has that commit's schema.

### 2.5 Staging API (Render)

Create a new Render web service from the branch, with root directory `server`, build command `npm ci` and start command `npm start`. Set the variables in §2.8. Then check:

```bash
curl -s https://<staging-api>/api/health   # {"status":"ok","database":"up"}
```

### 2.5a Least-privilege API role (recommended; try on staging first)

The API needs only to read and write rows. It runs no migrations at start-up. By default it connects as the schema owner, which could also alter tables or drop the audit trigger. To remove those abilities:

1. In the Supabase SQL editor (signed in as the project owner), create the role with a newly generated password:
   ```sql
   CREATE ROLE probashi_app LOGIN PASSWORD '<generated, 32+ characters>';
   ```
2. From `server/`, with `DATABASE_URL` set to the **owner** connection, run `npm run db:init -- --schema-only` again. The migration sees the role and grants it row access to every table, insert and read only on `audit_logs`, and nothing else.
3. Set the staging API's `DATABASE_URL` to the same pooler URL with the user `probashi_app.<project-ref>` and the new password. Keep the owner URL off Render; use it only from the operator's machine for migrations.
4. Check the role from the SQL editor:
   ```sql
   SET ROLE probashi_app;
   UPDATE probashi_shield.audit_logs SET action = action WHERE false;   -- expect: permission denied
   CREATE TABLE probashi_shield.probe (id int);                          -- expect: permission denied
   RESET ROLE;
   ```
5. Run the smoke test in §2.7. Each later migration re-applies the grants, so new tables are covered.

**Tested:** the whole HTTP integration suite runs as `probashi_app` against local PostgreSQL, and `migration.integration.test.js` checks every refusal above. **Not yet tried:** Supabase's pooler with a custom role. Do steps 1–5 on staging before production.

This is a privilege boundary for the application. It is not row-level security, and it does not isolate one tenant's rows from another's. Server-side authorization still does that.

### 2.6 Staging client (Vercel)

Create a preview deployment of `client/` with `VITE_API_URL=https://<staging-api>/api`. Add the preview's exact origin to the staging API's `CLIENT_ORIGINS`. Without it, the browser blocks every request (CORS).

### 2.7 Staging smoke test

Use synthetic accounts.

| # | Check | Expected |
|---|---|---|
| 1 | Worker signs in, runs the demo document audit | Red fee verdict with reasons |
| 2 | Pathways for Malaysia | Ranked options or explained "what to change" |
| 3 | Start a journey with a verified agency; pass stages 1–2 | Medical shows "Valid until" 90 days ahead |
| 4 | Try to extend medical validity (API `PATCH … {"expiresAt":"2099-12-31"}`) | 403 |
| 5 | Set a past target date on stage 3 | "Overdue" marker and one alert, no freeze |
| 6 | Simulate medical expiry (demo mode only) | Rollback, payments frozen, nominee alert |
| 7 | Second worker opens the first worker's journey URL | 403 |
| 8 | Admin opens agency reports and downloads evidence | Works |
| 9 | Agency account opens agency reports | Counts only, no report text |
| 10 | `admin@demo.com` / `Password123!` | 401 |
| 11 | Wait one sweep interval after a clearance lapses, without opening the app | Rollback recorded |

### 2.8 Environment variables

| Variable | Where | Value |
|---|---|---|
| `DATABASE_URL` | API | Supabase session pooler URL; percent-encode the password. Preferably the `probashi_app` role (§2.5a); the owner URL is only for migrations |
| `JWT_SECRET` | API | 48+ random bytes, different per environment |
| `CLIENT_ORIGINS` | API | Exact frontend origins, comma-separated, no trailing slash |
| `TRUST_PROXY_HOPS` | API | `0` until verified (see below) |
| `DEMO_MODE` | API | `false` in production; `true` only on the synthetic judging environment |
| `GEMINI_API_KEY` | API | Optional. Without it, workers use manual entry |
| `JOURNEY_SWEEP_INTERVAL_MS` | API | `60000` |
| `TELEGRAM_BOT_TOKEN` | API | Optional. The Telegram bot's token from @BotFather (§2.8a). The bot is off without it |
| `WHATSAPP_TOKEN` | API | Optional. Meta access token for the WhatsApp bot (§2.8b). The bot is off unless all four `WHATSAPP_*` are set |
| `WHATSAPP_PHONE_NUMBER_ID` | API | The test number's *Phone number ID* (not the phone number) |
| `WHATSAPP_APP_SECRET` | API | Meta app → App settings → Basic → *App secret*. Every webhook call is checked against it |
| `WHATSAPP_VERIFY_TOKEN` | API | Any long random text you choose; type the same text in Meta's webhook form |
| `VITE_API_URL` | Client | `https://<api-host>/api` |
| `VITE_DEMO_MODE` | Client | Matches the API's `DEMO_MODE` |

**`TRUST_PROXY_HOPS`.** The sign-up and sign-in limits key on the client address (audit finding F-08). Failed sign-ins lock one account from one address after 10 attempts, and one account from all addresses after 100. Registration allows 12 an hour per address and 300 an hour in total. With `0` behind Render's proxy, every visitor shares the proxy's address, and the API logs a warning at start-up when `NODE_ENV=production`. To verify on staging:

1. Set `TRUST_PROXY_HOPS=1` and redeploy.
2. From network A (for example, a phone on mobile data), make 11 failed sign-ins to a staging test account. The 11th returns 429.
3. From network B (for example, home broadband), sign in to the same account with the right password. It must succeed. If it does, keep `1`.
4. If network B is also locked, the app is still seeing a proxy address. Find out how many proxies sit in front of the API (for example, a CDN in front of Render), set the hop count to match, and repeat. Never set a number higher than the real proxy count: each extra hop lets a client forge its address with an `X-Forwarded-For` header.

`server/test/rateLimit.test.js` covers the logic with one hop: separate buckets per address, the account-wide ceiling, the registration ceiling, and that a forged header is ignored without a trusted hop. It cannot confirm Render's real hop count; only the staging check can.

**Sweep.** The sweep runs inside the web process at start-up and then every `JOURNEY_SWEEP_INTERVAL_MS`. On a Render plan that sleeps when idle, lapses wait until the next request wakes the service. `npm run sweep` (from `server/`, with the API's `DATABASE_URL`) runs one sweep and exits; it is safe alongside the web service and exits 1 if a journey must be retried. To process lapses while the service sleeps, schedule it, for example as a Render cron job every 5 minutes (`npm ci` then `npm run sweep`). Cron jobs are billed separately from the web service; check Render's current pricing. Verified locally: one run processed 9 lapsed journeys and a second run found none.

### 2.8a Telegram bot

The bot answers in Telegram with the same checks as the website: the risk level and reasons in Bangla, the official RAIMS status of any RL number, and a picture's text after the sender replies "হ্যাঁ". It stores and logs no message text or picture, and answers private chats only. Telegram needs no business verification and costs nothing.

1. In Telegram, open **@BotFather** (the one with the blue tick), send `/newbot`, give a name (`ShottiKina`) and a username ending in `bot` (for example `ShottiKinaBot`). BotFather replies with a token.
2. In Render → Environment add `TELEGRAM_BOT_TOKEN` with that token and save; Render redeploys. Never paste the token into chat, an issue or the repository.
3. At start-up the server tells Telegram its webhook address itself (Render's `RENDER_EXTERNAL_URL`; set `PUBLIC_URL` on other hosts) with a secret derived from the token. The log shows `Telegram bot webhook registered.`
4. Open `t.me/<username>`, press **Start** and send a scam message. The first answer after the free Render server has slept can take a minute; keep it awake for the demo and judging.
5. Optional, in BotFather: `/setdescription` and `/setuserpic` for the bot's profile.

If the token leaks, send `/revoke` to BotFather and put the new token in Render.

### 2.8b WhatsApp bot (waits for Meta business verification)

The same answers on WhatsApp. The code is in place, but Meta restricts a new business portfolio until the business is verified with registration papers (a trade licence); on December 18 the test account was restricted permanently for that reason (error 131031). Once a verified business exists: create the Meta app, set the four `WHATSAPP_*` variables in Render, and register `https://probashi-shield.onrender.com/api/whatsapp/webhook` with the verify token in WhatsApp → Configuration, subscribed to `messages` (#31).

### 2.9 Production

Only after 2.7 passes, and with your approval at each step:

1. **Backup** (1.1). Keep it until the release has run cleanly for a week.
2. **Migration:** 2.4 against production. The November API keeps working on the migrated schema.
3. **API:** deploy the merged `main` to the existing Render service. Set `CLIENT_ORIGINS` to the production frontend origin **before** this deploy, because this API rejects all other origins. Check `/api/health`.
4. **Client:** redeploy Vercel from the same commit with `VITE_DEMO_MODE=false`.
5. **Smoke test:** run rows 1, 3, 4, 7, 8 and 10 of 2.7 with a dedicated synthetic account. Then disable that account.

### 2.10 Rollback

| Problem | Action |
|---|---|
| Client broken | Vercel → Deployments → promote the previous deployment |
| API broken | Render → Manual Deploy → commit `648749b`. The database can stay migrated (verified compatible) |
| Data damaged | Restore the 1.1 backup with `pg_restore --clean --if-exists --no-owner`, then redeploy `648749b` |

One limit of the rollback: while the November API is live, it ignores the new columns. A worker could use the November `expiresAt` field again. Keep a rollback short, and redeploy this branch to restore the validity rule.

**Lesson from December 10:** deploy the API only after the migration. If the API goes first, every sign-in fails until the database catches up.

## Production migration record — December 10, 2026

**What happened first.** PR #6 was merged and Render deployed `main` (`b7c8416`) before the database was migrated. The new API reads `users.session_version` and `revoked_tokens`, which did not exist yet, so every sign-in returned 500. The fix below brought the database up to the deployed code. Nothing was rolled back.

| Step | Result |
|---|---|
| Target check | `server/.env` points at the production Supabase database (PostgreSQL 17.12, session pooler). Read-only inspection matched the owner's report: 8 tables, no `session_version`, no RLS policies, Supabase API roles without access to the schema. |
| Backups | Two `pg_dump` 17.12 custom-format dumps of the `probashi_shield` schema (one at the start, one immediately before the change), kept privately outside the repository and outside OneDrive. Each was restored into a scratch PostgreSQL 17.12 server and matched production table by table (row counts and a hash of every row). The restored copies were then dropped. |
| Data compatibility | Read-only: no row breaks a new constraint; no case-insensitive duplicate emails; the deadline rewrite in `safety.sql` matches 0 production rows. |
| Staging | Local PostgreSQL 17.12 with production's exact structure (schema-only restore) and synthetic data in production's shape and counts. `npm run db:init -- --schema-only` ran twice: every pre-existing row preserved (apart from one deliberately seeded deadline rewrite), 18 tables, fingerprints equal to Git. Server suite on 17.12: 86 passed, 0 skipped. 44 API checks against the migrated staging data passed. |
| Dry run on production | The full migration applied inside a transaction that always rolled back: both files applied in 0.7 s, 18 tables inside the transaction, existing data identical. After the rollback production still had 8 tables. |
| Migration | `npm run db:init -- --schema-only` against production, with the owner's approval: succeeded. |
| After | All 8 original tables identical in every original column (per-table hashes before and after). 18 tables; `users.session_version` and the `journey_steps` validity columns present; `schema_migrations` hashes equal `git show b7c8416:server/db/{schema,safety}.sql | sha256sum`; audit log append-only triggers present; 0 policies; `anon`, `authenticated` and `service_role` still without schema access. |
| Live checks | API health and CORS for the Vercel origin pass; sign-in no longer fails. The published `admin@demo.com` is refused. 28 workflow checks with temporary QA accounts (worker, second worker, nominee, admin, caseworker, agency representative) passed: registration, sign-in, logout revocation, forensics (manual entry and audit), journey start and the registry check, stage update, payment approval and its refusal before a stage passes, nominee consent, complaint submission, assignment, evidence upload and caseworker download, caseworker inbox, admin overview and audit log, risk report and evidence, agency approval, the agency's aggregate-only view, and cross-user and cross-role denials. |
| Cleanup | The QA accounts and every row they owned were deleted in one transaction (6 users, 2 documents, 1 journey, 1 consent, 1 complaint, 2 evidence files, 1 risk report, 1 agency link). Real users' rows and the original 16 audit entries are unchanged. The 27 audit entries written during the check remain, because the audit log is append-only; their actor is now empty. |

**Create a permanent administrator.** Nobody else ever sees the password.

1. On the live site, choose **Register** and create an account with your own private email (not `@demo.com`) and a long, unique password.
2. In Supabase, open **SQL Editor**, paste the following with your email, and run it:

   ```sql
   UPDATE probashi_shield.users
   SET role = 'admin', session_version = session_version + 1
   WHERE lower(email) = lower('your-email@example.com') AND email NOT ILIKE '%@demo.com'
   RETURNING id, email, role;
   ```

   It must return exactly one row. If it returns none, check the email.
3. Sign in again. The account now opens the admin pages.

**Still to do on the live site**

1. Rotate `JWT_SECRET` on Render (this signs everyone out once).
2. Reset the Supabase database password, then update `DATABASE_URL` on Render and in the local `server/.env`.
3. Set `TRUST_PROXY_HOPS=1` on Render, so sign-in limits see each visitor's own address.
4. Create a permanent administrator (above).
5. Keep the one-click demo for judges: set `DEMO_MODE=true` on Render and `VITE_DEMO_MODE=true` on Vercel, then redeploy Vercel. Only the worker and nominee demo accounts return; privileged `@demo.com` accounts stay blocked.
6. Decide on a scheduler for `npm run sweep` (for example, a Render cron job, which is billed).
7. Optional: try the `probashi_app` least-privilege role (§2.5a).

