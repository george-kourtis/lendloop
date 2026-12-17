#!/usr/bin/env bash
# Prepares the end-to-end test stack (docker-compose.e2e.yml) for a test run.
# `npm run test:e2e` runs it before Playwright; safe to run on its own.
#
#   1. starts the e2e Convex, n8n and Mailpit (separate from the dev stack)
#   2. recreates the e2e Convex, so the database starts empty, and writes its
#      URL and admin key to .env.e2e (read by playwright.config.ts)
#   3. sets its env vars and deploys the Convex functions to it
#   4. imports the n8n workflows when they changed, and the credentials
#   5. empties the e2e Mailpit inbox
#
# Prerequisite: `npm run setup` has run (.env.local, .env.automation and the
# n8n key file exist).
set -euo pipefail
cd "$(dirname "$0")/.."

export COMPOSE_FILE=docker-compose.e2e.yml
CONVEX_URL=http://127.0.0.1:3310
MAILPIT_URL=http://127.0.0.1:8026
ENV_FILE=.env.e2e

get_var() { node scripts/env-value.mjs "$1" "$2"; }

# Runs a step with its output in a log, shown only if the step fails (a fresh
# database makes Convex list every index it builds, on every run).
LOG=$(mktemp)
trap 'rm -f "$LOG"' EXIT
quiet() {
  if ! "$@" >"$LOG" 2>&1; then
    cat "$LOG" >&2
    # Arguments to `convex env set` include secrets; don't repeat them.
    echo "e2e stack: command failed: $1" >&2
    exit 1
  fi
}

for file in .env.local .env.automation .secrets/n8n-encryption-key; do
  if [ ! -e "$file" ]; then
    echo "$file is missing: run npm run setup first." >&2
    exit 1
  fi
done
node scripts/env-value.mjs .env.local --validate-clerk

# 1 + 2. Stack, with a fresh Convex ------------------------------------------------
echo "Starting the e2e stack (fresh Convex database)..."
docker compose up -d --wait mailpit n8n
docker compose up -d --wait --force-recreate convex-backend

ADMIN_KEY=$(docker compose exec -T convex-backend ./generate_admin_key.sh 2>/dev/null | tail -n 1)
umask 077 # .env.e2e holds the admin key
cat > "$ENV_FILE" <<EOF
# Written by scripts/e2e-stack.sh for each test run. Do not edit.
E2E_CONVEX_URL=$CONVEX_URL
E2E_CONVEX_ADMIN_KEY="$ADMIN_KEY"
EOF

# 3. Convex env vars + deploy -------------------------------------------------------
# The Convex CLI prefers these over the dev values in .env.local.
export CONVEX_SELF_HOSTED_URL=$CONVEX_URL
export CONVEX_SELF_HOSTED_ADMIN_KEY=$ADMIN_KEY
LENDLOOP_N8N_WEBHOOK_SECRET=$(get_var .env.automation LENDLOOP_N8N_WEBHOOK_SECRET)
LENDLOOP_CONVEX_AUTOMATION_SECRET=$(get_var .env.automation LENDLOOP_CONVEX_AUTOMATION_SECRET)
quiet npx convex env set CLERK_JWT_ISSUER_DOMAIN "$(get_var .env.local CLERK_JWT_ISSUER_DOMAIN)"
quiet npx convex env set LENDLOOP_N8N_WEBHOOK_URL "http://n8n:5678/webhook/lendloop-loan-events"
quiet npx convex env set LENDLOOP_N8N_WEBHOOK_SECRET "$LENDLOOP_N8N_WEBHOOK_SECRET"
quiet npx convex env set LENDLOOP_CONVEX_AUTOMATION_SECRET "$LENDLOOP_CONVEX_AUTOMATION_SECRET"
# Shared accounts exercise many writes in one run. Raise only this isolated
# deployment's hourly caps; default production limits are tested in Vitest.
quiet npx convex env set LENDLOOP_MAX_LISTINGS_PER_HOUR 1000
quiet npx convex env set LENDLOOP_MAX_REQUESTS_PER_HOUR 1000
quiet npx convex env set LENDLOOP_MAX_REQUEST_EMAILS_PER_LENDER_HOUR 1000
echo "Deploying Convex functions to the e2e backend..."
# `deploy`, not `dev --once`: dev would try to write the e2e URL into
# .env.local (pointing the normal app at the test database). No codegen:
# convex/_generated stays as `npx convex dev` left it.
quiet npx convex deploy -y --codegen disable

# 4. n8n -------------------------------------------------------------------------------
# Workflows are imported when they (or the bootstrap) changed since the last
# import into this n8n volume; credentials every run, so they always match
# .env.automation like Convex's. Bootstrap uses COMPOSE_FILE: the e2e n8n.
STAMP=/home/node/.n8n/lendloop-workflows.sha256
want=$(cat n8n/workflows/*.json scripts/n8n-bootstrap.sh | sha256sum | cut -d' ' -f1)
have=$(docker compose exec -T n8n cat "$STAMP" 2>/dev/null || true)
if [ "$want" != "$have" ]; then
  echo "Importing the n8n workflows..."
  quiet ./scripts/n8n-bootstrap.sh
  docker compose up -d --wait n8n
  echo "$want" | docker compose exec -T n8n sh -c "cat > $STAMP"
else
  quiet ./scripts/n8n-bootstrap.sh --credentials-only
fi

# 5. Empty inbox ----------------------------------------------------------------------
curl -fsS -X DELETE "$MAILPIT_URL/api/v1/messages" >/dev/null

echo "e2e stack ready: Convex $CONVEX_URL, n8n http://localhost:5679, Mailpit http://localhost:8026"
