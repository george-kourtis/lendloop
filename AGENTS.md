# LendLoop: agent rules

Next.js 16 · React 19 · self-hosted Convex · Clerk · Tailwind v4 · n8n. Read
the [README](README.md) section for the area you touch. Next.js 16 differs
from older versions: check `node_modules/next/dist/docs/` before using a
Next.js API.

**Done means** `npm test`, `typecheck`, `lint` and `format:check` pass (CI runs
the same), and UI changes are checked at 375px and desktop width. Fix code, not
rules: an `eslint-disable` needs a reason, and no `!` outside `tests/`.

## Ask before changing

- `convex/schema.ts`, indexes, backfills, anything that rewrites rows
- auth: `convex/lib/auth.ts`, `permissions.ts`, `hmac.ts`, `convex/http.ts`,
  `proxy.ts`, Clerk config
- npm packages (adding or upgrading, Next.js included)
- `n8n/workflows/`, `docker-compose*.yml`, `.env*.example`, `scripts/`

Never read or commit real `.env*` or `.secrets/` (`*.example` may be read). Never edit `convex/_generated/`.

## Structure

```
app/page.tsx, layout.tsx   public landing, root layout
app/(app)/<route>/         page.tsx + route-only types.ts, utils.ts, _components/
                           ((app)/layout.tsx runs auth.protect())
components/                used by 2+ routes: ui/, icons/, layout/, <domain>/
contexts/ hooks/ lib/      providers, hooks, frontend helpers (one per file)
types/                     shared frontend types per domain (e.g. loan.ts)
convex/  convex/lib/       backend; its helpers, constants, types
n8n/workflows/ scripts/    exported workflows (JSON), setup scripts
tests/                     Vitest
```

- One route uses it → route folder; two or more → shared folder.
- One component per `.tsx` file, icons included (`react/no-multi-comp`).
- `"use client"` on components with hooks, state, handlers or browser APIs.
- Inside a component: hooks first, each as its own statement (never inline,
  e.g. `useQuery(f, { today: useToday() })`), then other code, then
  `useEffect`s, then a blank line and the return.
- `convex/` never imports frontend code (ESLint). Import via `@/` (route-local files
  relatively); no barrels.
- Convex data types are derived (`FunctionReturnType`, `Doc`, `Id`,
  constants), never hand-copied. Props types stay in the component file.

## Backend

- Public functions: `requireViewer` (`lib/auth.ts`), then `can`/`assertCan`
  (`lib/permissions.ts`). No inline role or ownership checks.
- Queries paginate (`boundedPage`) or `.take(n)` with a constant from
  `lib/constants.ts`. Mutations that must see every row may `.collect()`
  with a reason.
- Creating, removing or changing the status of a user, tool or loan: call
  `bumpCounter`, `logActivity` with a key from `activityKey`, and extend
  `admin:backfill` for any new counter or activity type.
- Queries never read the clock (Convex caches them): they take `today`
  (`lib/today.ts`, client passes `useToday()`); internal ones take `now`.
  The one exception is the signed-out `tools.listPublic`, which bounds its
  date with `publicToday`. Loan actions take the member's date via
  `memberToday`.
- Env vars are declared in `convex/convex.config.ts` and read via `env`.
- Webhooks: verify the HMAC over the raw body before parsing, fail closed
  without a secret, answer 401 `{"error":"unauthorized"}`, store fixed
  failure codes. Queue loan events from mutations with
  `ctx.scheduler.runAfter`. See README "Automation" and "Security and data
  minimisation".

## Frontend

- Colour tokens from `app/globals.css` (`accent` for admin), never raw
  Tailwind palettes.
- After an action that moves or removes content, call `useAnnounce`
  (`hooks/useAnnounce.ts`) and keep focus. Leave room for the phone
  tab bar.
- Admin `page.tsx` lays out the whole page inside `RequireAdmin`; parts
  that query live in the route's `_components/` so they mount only for
  admins. Search, sort and filters go in the URL (`useListParams`).

## Tests

New or changed Convex functions get a convex-test test with a
permission-denied case; a new `can` action gets a case in
`tests/permissions.test.ts`. Keep the README Tests section current. UI tests
(React Testing Library) need new packages: ask first.

## Git

Branch `type/short-description` (feat, fix, refactor, docs, build, test,
chore). Merge to `main` only when asked; never push without asking.
Conventional Commits with a scope (`feat(admin): …`); refactors in their own
commit; update the README with behaviour, command or setting changes.
