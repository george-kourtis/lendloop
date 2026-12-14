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

Convex variables are declared in [`convex/convex.config.ts`](convex/convex.config.ts) and read through a typed `env`.

## Architecture

**Dates** are calendar dates ("4 to 6 December" means the same days to both neighbours), at most 30 days long and at most a year ahead. Queries take `today` as an argument instead of reading the clock, because Convex caches query results.

## Security and data minimisation

**Signed webhooks in both directions, with separate secrets.** HMAC rather than a shared bearer token: a token travels with every request and works forever if captured, while a signature never sends the secret, covers the body, and is accepted for only five minutes after its timestamp (a captured one can be replayed within that window; there are no nonces).

```text
X-LendLoop-Timestamp: <unix seconds>
X-LendLoop-Signature: v1=<hex HMAC-SHA256(secret, signed string)>
Convex → n8n: "<timestamp>.<raw body>"
n8n → Convex: "<timestamp>.POST <path>.<raw body>"
```

## Tests

```bash
npm test && npm run typecheck && npm run lint && npm run format:check
npm run build   # extra local check
```

The Vitest suite covers:

- Permissions as a table, and calendar dates.
- HMAC: tampered, stale and unsigned requests.

## What I'd change for production

- **Content-Security-Policy.** Only `frame-ancestors` is set today. Clerk loads scripts from its own domain, so a full CSP needs Clerk's allowlist and testing.
