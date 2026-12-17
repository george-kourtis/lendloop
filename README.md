# LendLoop

**Borrow what you need. Lend what you don't.**

A neighbourhood tool-lending board with automated emails and reminders. Built with **Next.js 16 (App Router), React 19, TypeScript, Clerk, Convex, n8n and Tailwind CSS v4**. Convex, n8n and Mailpit run in Docker; Next.js runs on your machine.

## Features

- **Public:** tools available today (name and category only) and Clerk sign-in.
- **Members:** list tools, edit them (not once a loan is approved) and delete them (not while one is out on loan; upcoming loans and requests are cancelled and the borrowers told); search by name or filter by category; see booked dates; request a date range.
- **Loans:** waiting, active and history groups. Lenders approve (with a warning about overlapping requests that will be declined), decline, cancel an approved loan before it starts and mark it returned. Borrowers cancel until the start date. While a loan is approved, each side sees the other's email to arrange the hand-over.
- **Admin:** overview, members, listings, loans and an audit log; Trusted Lender badges, listing moderation and closing a loan for an absent lender.
- **Automation:** loan emails, daily reminders (pickup, due soon, overdue, waiting requests), expiry, an ops digest and error alerts. Each loan shows its email history: borrowers see their own emails, lenders also see the reminders sent to their borrower.
- **UX:** search and filters in the URL (search updates after a short pause), email links to the right loan, a phone tab bar, screen-reader announcements and focus recovery.

## Quick start

Prerequisites: **Node 22.13+, 24 LTS or 26+** (CI and `.nvmrc` use 24), npm, Docker with Compose 2.24+, bash and openssl (macOS, Linux or WSL2), and a free Clerk account. Start Docker first.

```bash
git clone https://github.com/george-kourtis/lendloop.git lendloop && cd lendloop
npm ci
cp .env.local.example .env.local
# Complete "Clerk setup" below and fill in its three settings.
npm run setup
npm run dev
```

`npm run setup` checks the Clerk settings first, generates secrets, starts Docker, deploys Convex and activates the four [n8n workflows](n8n/workflows). It finishes when the loan webhook rejects an unsigned request with 401 (the workflow is registered; try the flow below for email). It can be re-run without losing data.

| Service          | URL                                                                  |
| ---------------- | -------------------------------------------------------------------- |
| App              | http://localhost:3000                                                |
| Mailpit inbox    | http://localhost:8025                                                |
| n8n              | http://localhost:5678; create a local owner account on first visit   |
| Convex dashboard | http://localhost:6791; use the generated admin key from `.env.local` |

After editing Convex functions, run `npx convex dev` in a second terminal to deploy on save.

## Clerk setup

1. Create an application at [Clerk](https://dashboard.clerk.com). Email sign-in is enough; enable **First and last name**.
2. Activate the [Convex integration](https://dashboard.clerk.com/apps/setup/convex), which adds `"aud": "convex"` to the session token. Under **Sessions → Customize session token**, add:

   ```json
   {
     "name": "{{user.first_name}}",
     "email": "{{user.primary_email_address}}",
     "role": "{{user.public_metadata.role}}"
   }
   ```

   Older setups can instead use a JWT template named **`convex`** with these claims and `"aud": "convex"`; the app falls back to it.

3. Copy the keys and Frontend API URL into `.env.local`:

   ```dotenv
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   CLERK_JWT_ISSUER_DOMAIN=https://<your-instance>.clerk.accounts.dev
   ```

4. To make an admin, sign in once, then set the user's **Public metadata** to `{ "role": "admin" }` and sign out and in (or wait about a minute for the token to refresh). Public metadata is used because users can't edit it.

## Trying it out

Use two accounts in separate browser windows, or seed neighbours and loans around one account:

```bash
npx convex run demo:seed '{"email":"<the email you signed in with>"}'
```

1. **Borrow:** Alice lists a tool; Bob requests it. Mailpit shows Alice's email; its link opens the loan in Incoming requests.
2. **Approve and return:** Alice approves. Both now see each other's email on the loan. Alice marks it returned after the hand-over, or cancels it before the start date (Bob is emailed).
3. **Moderate:** as admin, remove a listing in Admin → Listings. Requests and upcoming loans close; a loan in progress stays open until Admin → Loans marks it returned. Check the activity log and Trusted Lender controls.
4. **Remind:** make a loan overdue and run the daily workflows. A reminder is sent once per loan per UTC day; at three days overdue the lender gets a one-time notice. The digest goes to `ops@lendloop.local` and is skipped when empty.

   ```bash
   npx convex run demo:makeOverdue
   npx convex run demo:makeOverdue '{"loanId":"<id>","daysOverdue":3}'
   npm run n8n:reminders
   npm run n8n:digest
   ```

5. **Failures:** make Mailpit reject member emails (ops alerts still arrive), then restore it. Recreating Mailpit empties its inbox. Use the CLI commands: n8n's **Execute workflow** button doesn't trigger the error workflow.

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.mail-failure.yml up -d mailpit
   docker compose up -d mailpit
   ```

   To see an outage instead, stop `convex-backend`, run `npm run n8n:reminders` and start it again: the fetch retries, then ops is alerted.

Other cases without waiting:

```bash
npx convex run demo:setLoanDates '{"loanId":"<id>","startInDays":1,"endInDays":3}'
npx convex run loans:expire   # closes pending requests whose start date passed
node --env-file=.env.automation scripts/signed-request.mjs /automation/admin-digest '{}'   # read-only
node --env-file=.env.automation scripts/signed-request.mjs /automation/due-reminders '{}' --stale       # 401
node --env-file=.env.automation scripts/signed-request.mjs /automation/due-reminders '{}' --bad-secret  # 401
```

## Environment variables

Only `*.example` files are committed; real env files, `.secrets/` and Playwright sessions are gitignored. Setup scripts parse env files with Node's `parseEnv` ([`scripts/env-value.mjs`](scripts/env-value.mjs)) instead of sourcing them, so a value can never run as shell code.

| File / setting                                    | Purpose and default                                   |
| ------------------------------------------------- | ----------------------------------------------------- |
| `.env.local`: `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk browser key; required                           |
| `CLERK_SECRET_KEY`                                | Clerk server key; required                            |
| `CLERK_JWT_ISSUER_DOMAIN`                         | Clerk Frontend API origin; required, copied to Convex |
| `NEXT_PUBLIC_CONVEX_URL`                          | Browser API URL; setup writes `http://127.0.0.1:3210` |
| `CONVEX_SELF_HOSTED_URL`, `…_ADMIN_KEY`           | CLI deployment and admin key; generated by setup      |
| `E2E_ADMIN_EMAIL`, `E2E_BORROWER_EMAIL`           | Optional Clerk development users for E2E tests        |
| `.env.automation`: `LENDLOOP_N8N_WEBHOOK_SECRET`  | Convex → n8n HMAC secret; generated                   |
| `LENDLOOP_CONVEX_AUTOMATION_SECRET`               | n8n → Convex HMAC secret; generated                   |
| `LENDLOOP_APP_URL`                                | Base URL for email links; `http://localhost:3000`     |
| `LENDLOOP_OPS_EMAIL`                              | Alert and digest inbox; `ops@lendloop.local`          |

Convex variables are declared in [`convex/convex.config.ts`](convex/convex.config.ts) and read through a typed `env`. Optional abuse limits (`npx convex env set`, whole numbers 1–1000, default 10 per hour): `LENDLOOP_MAX_LISTINGS_PER_HOUR` and `LENDLOOP_MAX_REQUESTS_PER_HOUR` per member, `LENDLOOP_MAX_REQUEST_EMAILS_PER_LENDER_HOUR` per lender across all borrowers. The E2E deployment raises them, since shared test accounts write a lot in one run. Separately, a member can have at most 50 active listings (`MAX_ACTIVE_LISTINGS`), so one account can't push everyone else's tools out of view.

`.env.automation` is kept apart from the env files Next.js loads, so the app never sees the HMAC secrets. Setup imports them as encrypted **n8n Crypto credentials** and Compose blanks them in n8n's environment, so Code nodes can't read them. n8n's encryption key is a Docker secret file (`.secrets/n8n-encryption-key`, mode 600), not an env var. Code nodes may read non-secret settings through `$env` and load only Node's `crypto` (for constant-time comparison). Setup points Convex at `http://n8n:5678/webhook/lendloop-loan-events` (`LENDLOOP_N8N_WEBHOOK_URL`; unset, events are marked `not_configured`); n8n calls Convex at `http://convex-backend:3211`, the signing script at `CONVEX_SITE_URL` (default `http://127.0.0.1:3211`). After changing either secret, **rerun `npm run setup`** so both ends change together.

## Architecture

```mermaid
flowchart LR
  Browser[Next.js app in the browser] -->|sign-in| Clerk[Clerk]
  Proxy[proxy.ts + layout auth.protect] -.->|session| Clerk
  Browser -->|queries / mutations + Clerk JWT| Convex[Convex]
  Convex -->|verifies JWT issuer and audience, reads role| Clerk
  Convex --> DB[(users, tools, loans, events, activity, counters)]
  Crons[Convex crons: expiry, re-send, stale claims] --> Convex
  Convex -->|signed loan event, after commit| n8n[n8n]
  n8n -->|signed fetch / reports| Convex
  n8n --> Mail[Mailpit SMTP]
```

**Why this shape.** Convex holds all data and rules, and n8n only sends email: workflows never decide who gets what, they ask Convex. Self-hosted Convex lets the two call each other by Docker service name, without an account or a public tunnel; ports bind to `127.0.0.1`. Pages are client components because data arrives through Convex's realtime subscriptions and Clerk runs in the browser; [`proxy.ts`](proxy.ts) makes the session available and the `(app)` layout requires sign-in, but every Convex function checks the caller again.

**Loans** move `pending → approved → returned`, or close as declined, cancelled or expired; one table in [`convex/lib/loans.ts`](convex/lib/loans.ts) defines each closing (status, reason, audit type), and the backfill rebuilds history from the same table. Approving rechecks dates and declines overlapping requests in the same transaction, so two approvals can't overlap. A tool is unavailable from the start of an approved loan until it is marked returned, including when overdue. Listings are soft-deleted so loan history keeps its tool.

**Dates** are calendar dates ("4 to 6 December" means the same days to both neighbours), at most 30 days long and at most a year ahead. "Today" is the member's own date: the app sends it with each query and loan action, and loan actions accept it only if it is today somewhere on Earth at that moment (UTC−12 to UTC+14), so a wrong clock or a crafted date can't book a day already gone or make a started loan look upcoming. Queries take `today` as an argument instead of reading the clock, because Convex caches query results; the signed-out landing page also bounds it, so visitors can't ask which tools are booked on other days. Scheduled jobs use UTC; expiry runs at 12:07 UTC, when a start date has passed everywhere.

**Contact details** are shared only between the two parties of an approved loan, the point where they need to meet, and disappear once it closes. A message thread inside the app is the natural next step.

Counters (members, Trusted Lenders, listings, loans and requests, log entries) let the admin pages show totals without scanning tables; they and the audit entries change in the same mutation as the data; `admin:backfill` rebuilds them but must run with writes stopped. Layout: `app/` routes, `components/` shared UI, `convex/lib/` backend rules, `n8n/workflows/`, `tests/` and `e2e/`.

## Authorization

Every public Convex function that acts on a tool, loan or another member resolves the caller with `requireViewer`, then asks [`convex/lib/permissions.ts`](convex/lib/permissions.ts) (`can` / `assertCan`); lists of the caller's own data are scoped by indexes keyed on the caller. Rules live in one file, so they are tested as a table; UI checks only shape navigation.

| Caller     | Access                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------ |
| Anonymous  | Names and categories of available tools; no people                                               |
| Member     | Own listings; borrow others' tools; own loans; decide, cancel and return loans of own tools      |
| Admin      | Member rights plus members, all loans, badges, removing any listing and closing any started loan |
| Automation | Four HMAC-signed `/automation/*` endpoints; everything behind them is internal                   |

Admins can't approve or decline for a lender: that is the lender's decision. Roles come from the signed Clerk token, so revoking one takes effect at the next token refresh (about a minute). Profiles are upserted on sign-in; a Clerk webhook would sync changes and deletions immediately.

## Automation

1. **Loan events:** a mutation schedules the webhook after it commits, so a rolled-back change sends nothing. n8n answers at once, emails the recipient and reports the result.
2. **Daily reminders (09:00 UTC):** n8n fetches the day's reminders, emails each one and reports each result.
3. **Admin digest (09:15 UTC):** failures and expiries from the last day and loans three or more days overdue.
4. **Error alerts:** a failed run emails ops. Failed emails are already recorded on their loan by the workflow that sent them.

**Delivery is at-least-once, records are idempotent.** Each email has a key (`notify:<loanId>:<event>`, `overdue:<loanId>:<date>`, `<type>:<loanId>`), and reports upsert by key, so a retry never adds a row and a sent record is never downgraded. An email can still go out twice: if n8n sends it and then fails to report, the loan event is retried, and the reminder's claim expires so the next run tries again. That is the right failure for reminders; missing one is worse than a duplicate.

**Retries.** Convex sends a loan event up to five times (10 s, 1 min, 10 min, 1 h) on network errors, 5xx, 404, 408 and 429; other 4xx stop. A 15-minute cron re-sends stalled events a few more times within 24 hours. n8n tries each HTTP call and every email except reminders up to three times, five seconds apart, and keeps a 7-day list of emailed events so a re-sent event isn't emailed twice. Reminder emails aren't retried within a run (n8n would re-run the whole batch and re-send the ones that worked): a failed reminder is offered again by the next run (the next day, or Run now) if the loan still qualifies. Pickup reminders are only offered the day before, and a missed overdue email is replaced by the next day's. Reminders are claimed for an hour per run, so overlapping runs don't double-send, and unreported claims are marked failed after that. Failures show on the loan card, in n8n executions, the error alert and the digest.

**Limits.** A reminder fetch returns at most 500 items (pickup, nudges and due-soon first, then oldest overdue); recovery scans at most 2,000 failed rows. Plenty for a neighbourhood.

## Security and data minimisation

**Signed webhooks in both directions, with separate secrets.** HMAC rather than a shared bearer token: a token travels with every request and works forever if captured, while a signature never sends the secret, covers the body, and is accepted only within five minutes of its timestamp (a captured one can be replayed within that window; there are no nonces).

```text
X-LendLoop-Timestamp: <unix seconds>
X-LendLoop-Signature: v1=<hex HMAC-SHA256(secret, signed string)>
Convex → n8n: "<timestamp>.<raw body>"
n8n → Convex: "<timestamp>.POST <path>.<raw body>"
```

The signature is checked over the raw body before parsing, in constant time, within five minutes of the timestamp, and fails closed without a secret. n8n's signatures include the endpoint, so a captured reminder report can't be replayed against another route. Failures get a fixed `401 {"error":"unauthorized"}`, signed but malformed bodies 400, an unknown loan or bad key 422, and bodies over 16 KB 413. Workflow exports reference credentials and never contain secrets (a test checks).

**Each party gets only what it needs.**

- Anonymous visitors see no people. Members see names and badges, and a counterpart's email only on an approved loan they are part of.
- Loan webhooks carry the event, IDs, tool name, dates and the recipient's name and email: no counterpart details, no description.
- Activity is filtered per viewer and stores fixed failure codes, never provider errors. A lender sees whether their borrower's reminders went out, not why one bounced.
- Ops alerts and the digest leave out recipients and run inputs. Successful n8n runs aren't kept (editor test runs are, like failures); saved runs are pruned after seven days.
- Emails are plain text. Listings reject hidden control and direction characters, tool names reject web and email addresses (mail clients would turn them into links), and link-like display names show as "Neighbour".

Other headers: `frame-ancestors 'none'` and `X-Frame-Options: DENY`, `nosniff`, a `Permissions-Policy` that turns off camera, microphone and location, a strict referrer policy and no `X-Powered-By`. Anyone with n8n editor access can sign calls, so access to n8n must be restricted.

## Tests

```bash
npm test && npm run typecheck && npm run lint && npm run format:check
npm run build   # extra local check
```

CI runs the first four. Most of the Vitest tests run real Convex functions against an in-memory database (convex-test) and cover:

- Permissions as a table, permission-denied cases for public functions, and email-linked loans opened from the wrong side.
- Loan rules: overlaps, dates and the member's-own-date window, cancel and withdraw, editing or deleting a booked tool, contact sharing, expiry, moderation, rate limits, name search.
- HMAC: tampered, stale, unsigned and cross-endpoint requests; workflow exports have no secrets, call only existing routes, sign for the endpoint they call, and template every event and reminder Convex sends.
- Automation: retries, stale-event suppression, claims, idempotent reports, recovery, the digest, and who sees which email.
- Counters, audit entries and the backfill rebuilding them; pagination and bounded scans; setup-script regressions.

## End-to-end tests

Playwright drives the real app, Clerk, Convex, n8n and Mailpit in a separate `lendloop-e2e` Compose stack (app 3002, Convex 3310/3311, n8n 5679, Mailpit 8026), whose Convex is recreated and seeded and whose inbox is emptied on each run, so dev data is untouched. Tags pick the projects: `@writes` runs on desktop only, `@phone-only` and `@desktop-only` on one width, `@infra` (stops n8n or Mailpit) in its own project. Once: run `npx playwright install chromium`, create an admin and a member in the Clerk **development** instance, and set `E2E_ADMIN_EMAIL` and `E2E_BORROWER_EMAIL`.

```bash
npm run test:e2e        # desktop + 375px
npm run test:e2e:ui     # Playwright UI
npm run test:e2e:infra  # stops n8n or Mailpit mid-flow
npm run e2e:down
```

Coverage: the full lending flow with real emails, deep links, filters, moderation, signature rejection, reminders, recovery after outages, and the phone layout with maximum-length text. Prefer the npm commands: a bare `npx playwright test` reuses data from the last run.

CI runs `npm run test:e2e` on every push to `main` and on pull requests from this repository (fork PRs get no secrets, so the job is skipped), and `npm run test:e2e:infra` on pushes to `main` only. The job writes `.env.local` from five repository secrets for the Clerk **development** instance (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_JWT_ISSUER_DOMAIN`, `E2E_ADMIN_EMAIL`, `E2E_BORROWER_EMAIL`) and generates fresh automation secrets and an n8n key for each run. On a failure it uploads the Playwright report, traces and stack logs for a week; traces hold the test users' session cookies.

## Troubleshooting

| Problem                                    | Check                                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Setup rejects Clerk settings               | Fill in all three real values                                                                    |
| Signed in but session rejected             | Convex integration (`aud`) and issuer; rerun setup, sign out and in                              |
| Name or admin role missing                 | Session token claims and public metadata; refresh the session                                    |
| App unreachable                            | Run `npm run dev`: Compose doesn't run Next.js                                                   |
| Emails missing                             | `docker compose ps`, the loan's activity, n8n Executions                                         |
| Port conflict                              | App 3000, Convex 3210/3211, n8n 5678, dashboard 6791, Mailpit 8025                               |
| n8n exits with `EACCES` on its key (Linux) | n8n runs as uid 1000 and the key is mode 600: `sudo chown 1000:1000 .secrets/n8n-encryption-key` |

`docker compose down -v` then `npm run setup` resets everything, **including the n8n owner account**.

## What I'd change for production

In priority order:

1. **Durable delivery (outbox).** Today a loan event is retried for about two hours and then marked failed, so a longer n8n outage loses those emails, and a loan email that bounced, or failed during a mail outage of more than a minute or so, is never re-sent (n8n reports both the same way; they should be told apart). An outbox table drained by a worker, with dead letters and an admin "re-send" button, makes delivery survive outages and lets ops fix a bounce.
2. **Hosting.** Managed Convex, Next.js on a platform like Vercel, n8n behind HTTPS with Postgres and queue mode instead of SQLite, backups, and an SMTP provider with SPF/DKIM/DMARC and bounce webhooks. Ops alerts should leave through a separate channel, so a mail outage can still alert.
3. **Scheduled jobs that catch up.** If Convex or n8n is down at 09:00, that day's reminders are skipped (with n8n down, nothing alerts either); a pickup reminder is only due the day before. Hourly runs that pick up anything still due would fix it, a Convex check could alert when no reminder fetch has arrived by 10:00 UTC, and reminders could follow each neighbourhood's timezone instead of UTC.
4. **Exactly-once emails where it matters.** A provider idempotency key (the record key) stops duplicates when a send succeeds but the report fails.
5. **Secrets and abuse.** Managed secrets with two-key rotation, nonces for strict replay rejection, a full CSP, edge rate limiting and Clerk bot protection.
6. **Privacy.** Clerk webhooks for profile changes and deletion, data export, retention periods and email preferences.
7. **Scale and visibility.** Cursor-based reminder and recovery batches, monitored queue age, secret scanning in CI.
8. **Observability.** Error tracking (such as Sentry) for the app and Convex functions, structured logs with a request ID carried from the app through Convex and n8n, and alerts on webhook failure rates and reminder runs, instead of relying on the ops inbox.
