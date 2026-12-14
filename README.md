# LendLoop

**Borrow what you need. Lend what you don't.**

A neighbourhood tool-lending board. Built with **Next.js 16 (App Router), React 19, TypeScript, Convex and Tailwind CSS v4**. Convex and Mailpit run in Docker; Next.js runs on your machine.

## Quick start

Prerequisites: **Node 22.13+, 24 LTS or 26+** (`.nvmrc` uses 24), npm and Docker with Compose 2.24+. Start Docker first.

```bash
npm ci
cp .env.local.example .env.local
docker compose up -d
docker compose exec convex-backend ./generate_admin_key.sh   # copy into .env.local
npm run dev
```

| Service          | URL                                                        |
| ---------------- | ---------------------------------------------------------- |
| App              | http://localhost:3000                                      |
| Mailpit inbox    | http://localhost:8025                                      |
| Convex dashboard | http://localhost:6791; use the admin key from `.env.local` |

## What I'd change for production

- **Content-Security-Policy.** Only `frame-ancestors` is set today. Clerk loads scripts from its own domain, so a full CSP needs Clerk's allowlist and testing.
