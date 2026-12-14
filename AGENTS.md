# LendLoop: agent rules

Next.js 16 · React 19 · Tailwind v4. Read
the [README](README.md) section for the area you touch. Next.js 16 differs
from older versions: check `node_modules/next/dist/docs/` before using a
Next.js API.

**Done means** `typecheck`, `lint` and `format:check` pass, and UI changes
are checked at 375px and desktop width. Fix code, not rules: an
`eslint-disable` needs a reason, and no `!` outside `tests/`.

## Ask before changing

- npm packages (adding or upgrading, Next.js included)
- `docker-compose*.yml`, `.env*.example`

Never read or commit real `.env*` (`*.example` may be read).

## Structure

```
app/page.tsx, layout.tsx   public landing, root layout
```

- One component per `.tsx` file, icons included (`react/no-multi-comp`).

## Frontend

- Colour tokens from `app/globals.css` (`accent` for admin), never raw
  Tailwind palettes.

## Git

Branch `type/short-description` (feat, fix, refactor, docs, build, test,
chore). Merge to `main` only when asked; never push without asking.
Conventional Commits with a scope (`feat(admin): …`); refactors in their own
commit; update the README with behaviour, command or setting changes.
