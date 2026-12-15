# LendLoop

**Borrow what you need. Lend what you don't.**

A neighbourhood tool-lending board. Built with **Next.js 16 (App Router), React 19, TypeScript, Clerk, Convex and Tailwind CSS v4**. Convex and Mailpit run in Docker; Next.js runs on your machine.

## Quick start

Prerequisites: **Node 22.13+, 24 LTS or 26+** (`.nvmrc` uses 24), npm, Docker with Compose 2.24+ and a free Clerk account. Start Docker first.

```bash
npm ci
cp .env.local.example .env.local
# Complete "Clerk setup" below and fill in its three settings.
docker compose up -d
docker compose exec convex-backend ./generate_admin_key.sh   # copy into .env.local
npx convex env set CLERK_JWT_ISSUER_DOMAIN <your Frontend API URL>
npx convex dev --once
npm run dev
```

| Service          | URL                                                        |
| ---------------- | ---------------------------------------------------------- |
| App              | http://localhost:3000                                      |
| Mailpit inbox    | http://localhost:8025                                      |
| Convex dashboard | http://localhost:6791; use the admin key from `.env.local` |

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

## Environment variables

Only `*.example` files are committed; real env files are gitignored.

| File / setting                                    | Purpose and default                                        |
| ------------------------------------------------- | ---------------------------------------------------------- |
| `.env.local`: `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk browser key; required                                |
| `CLERK_SECRET_KEY`                                | Clerk server key; required                                 |
| `CLERK_JWT_ISSUER_DOMAIN`                         | Clerk Frontend API origin; required, also set in Convex    |
| `NEXT_PUBLIC_CONVEX_URL`                          | Browser API URL; `http://127.0.0.1:3210`                   |
| `CONVEX_SELF_HOSTED_URL`, `…_ADMIN_KEY`           | CLI deployment and admin key; from `generate_admin_key.sh` |

Convex variables are declared in [`convex/convex.config.ts`](convex/convex.config.ts) and read through a typed `env`. Optional abuse limits (`npx convex env set`, whole numbers 1–1000, default 10 per hour): `LENDLOOP_MAX_LISTINGS_PER_HOUR` and `LENDLOOP_MAX_REQUESTS_PER_HOUR` per member, `LENDLOOP_MAX_REQUEST_EMAILS_PER_LENDER_HOUR` per lender across all borrowers. Separately, a member can have at most 50 active listings (`MAX_ACTIVE_LISTINGS`), so one account can't push everyone else's tools out of view.

## Architecture

**Loans** move `pending → approved → returned`, or close as declined, cancelled or expired; one table in [`convex/lib/loans.ts`](convex/lib/loans.ts) defines each closing (status, reason, audit type), and the backfill rebuilds history from the same table. Approving rechecks dates and declines overlapping requests in the same transaction, so two approvals can't overlap. A tool is unavailable from the start of an approved loan until it is marked returned, including when overdue. Listings are soft-deleted so loan history keeps its tool.

**Dates** are calendar dates ("4 to 6 December" means the same days to both neighbours), at most 30 days long and at most a year ahead. "Today" is the member's own date: the app sends it with each query and loan action, and loan actions accept it only if it is today somewhere on Earth at that moment (UTC−12 to UTC+14), so a wrong clock or a crafted date can't book a day already gone or make a started loan look upcoming. Queries take `today` as an argument instead of reading the clock, because Convex caches query results; the signed-out tool list also bounds it, so visitors can't ask which tools are booked on other days. Scheduled jobs use UTC; expiry runs at 12:07 UTC, when a start date has passed everywhere.

Counters (members, Trusted Lenders, listings, loans and requests, log entries) let the admin pages show totals without scanning tables; they and the audit entries change in the same mutation as the data; `admin:backfill` rebuilds them but must run with writes stopped.

## Authorization

Every public Convex function resolves the caller with `requireViewer`, then asks [`convex/lib/permissions.ts`](convex/lib/permissions.ts) (`can` / `assertCan`). Rules live in one file, so they are tested as a table; UI checks only shape navigation.

| Caller     | Access                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------ |
| Anonymous  | Names and categories of available tools; no people                                               |
| Member     | Own listings; borrow others' tools; own loans; decide, cancel and return loans of own tools      |
| Admin      | Member rights plus members, all loans, badges, removing any listing and closing any started loan |
| Automation | Four HMAC-signed `/automation/*` endpoints; everything behind them is internal                   |

Admins can't approve or decline for a lender: that is the lender's decision. Roles come from the signed Clerk token, so revoking one takes effect at the next token refresh (about a minute). Profiles are upserted on sign-in; a Clerk webhook would sync changes and deletions immediately.

## Security and data minimisation

**Signed webhooks in both directions, with separate secrets.** HMAC rather than a shared bearer token: a token travels with every request and works forever if captured, while a signature never sends the secret, covers the body, and is accepted for only five minutes after its timestamp (a captured one can be replayed within that window; there are no nonces).

```text
X-LendLoop-Timestamp: <unix seconds>
X-LendLoop-Signature: v1=<hex HMAC-SHA256(secret, signed string)>
Convex → n8n: "<timestamp>.<raw body>"
n8n → Convex: "<timestamp>.POST <path>.<raw body>"
```

The signature is checked over the raw body before parsing, in constant time, within five minutes of the timestamp, and fails closed without a secret. n8n's signatures include the endpoint, so a captured reminder report can't be replayed against another route. Failures get a fixed `401 {"error":"unauthorized"}`, signed but malformed bodies 400, an unknown loan or bad key 422, and bodies over 16 KB 413.

## Tests

```bash
npm test && npm run typecheck && npm run lint && npm run format:check
npm run build   # extra local check
```

Most of the Vitest tests run real Convex functions against an in-memory database (convex-test) and cover:

- Permissions as a table, permission-denied cases for public functions, and email-linked loans opened from the wrong side.
- Loan rules: overlaps, dates and the member's-own-date window, cancel, expiry, moderation, rate limits, name search.
- HMAC: tampered, stale, unsigned and cross-endpoint requests.
- Automation: retries, stale-event suppression, claims, idempotent reports, recovery, the digest, and who sees which email.
- Counters, audit entries and the backfill rebuilding them; pagination and bounded scans.

## What I'd change for production

- **Content-Security-Policy.** Only `frame-ancestors` is set today. Clerk loads scripts from its own domain, so a full CSP needs Clerk's allowlist and testing.
