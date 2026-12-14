# LendLoop

**Borrow what you need. Lend what you don't.**

A neighbourhood tool-lending board. Built with **Next.js 16 (App Router), React 19, TypeScript and Tailwind CSS v4**.

## Quick start

Prerequisites: **Node 22.13+, 24 LTS or 26+** (`.nvmrc` uses 24) and npm.

```bash
npm ci
npm run dev
```

The app runs at http://localhost:3000.

## What I'd change for production

- **Content-Security-Policy.** Only `frame-ancestors` is set today. Clerk loads scripts from its own domain, so a full CSP needs Clerk's allowlist and testing.
