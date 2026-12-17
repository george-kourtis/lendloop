#!/usr/bin/env bash
# One-time local setup (safe to re-run):
#   1. creates .env.automation and the n8n key file with fresh random secrets
#      (if missing)
#   2. starts Convex, n8n and Mailpit with docker compose
#   3. writes the Convex admin key/URLs into .env.local
#   4. configures Convex env vars and deploys the Convex functions
#   5. imports and activates the n8n workflows
#
# Prerequisite: Clerk keys in .env.local (see README "Clerk setup").
set -euo pipefail
cd "$(dirname "$0")/.."

# Replace KEY=... in a file, or append it.
set_var() {
  local file=$1 key=$2 value=$3
  touch "$file"
  if grep -q "^${key}=" "$file"; then
    local tmp; tmp=$(mktemp)
    awk -v k="$key" -v v="$value" 'BEGIN{FS=OFS="="} $1==k {print k "=" v; next} {print}' "$file" > "$tmp"
    mv "$tmp" "$file"
  else
    echo "${key}=${value}" >> "$file"
  fi
}
get_var() { node scripts/env-value.mjs "$1" "$2"; }

# 1. Automation secrets (n8n + Convex) ------------------------------------------
# Kept out of `.env` on purpose: Next.js auto-loads `.env`, and the web app
# doesn't need these secrets.
SECRETS=.env.automation
if [ ! -f "$SECRETS" ]; then
  echo "Creating $SECRETS with random secrets..."
  cp .env.automation.example "$SECRETS"
  for key in LENDLOOP_N8N_WEBHOOK_SECRET LENDLOOP_CONVEX_AUTOMATION_SECRET; do
    set_var "$SECRETS" "$key" "$(openssl rand -hex 32)"
  done
fi
chmod 600 "$SECRETS"

# n8n's encryption key lives in a file mounted as a Docker secret (not an env
# var, which every Code node could read). Generated once: n8n's stored
# credentials depend on it.
KEY_FILE=.secrets/n8n-encryption-key
if [ ! -s "$KEY_FILE" ]; then
  mkdir -p .secrets
  chmod 700 .secrets
  openssl rand -hex 32 | tr -d '\n' > "$KEY_FILE"
fi
chmod 600 "$KEY_FILE"

for key in LENDLOOP_N8N_WEBHOOK_SECRET LENDLOOP_CONVEX_AUTOMATION_SECRET; do
  value=$(get_var "$SECRETS" "$key")
  if [ -z "$value" ] || [ "$value" = "replace-me" ]; then
    echo "$key is not set in $SECRETS." >&2
    exit 1
  fi
done

if [ ! -f .env.local ]; then
  cp .env.local.example .env.local
fi
chmod 600 .env.local # holds the Clerk secret key and the Convex admin key

ISSUER=$(get_var .env.local CLERK_JWT_ISSUER_DOMAIN)
if [ -z "$ISSUER" ] || [[ "$ISSUER" == *your-instance* ]]; then
  echo "Please add your Clerk keys and CLERK_JWT_ISSUER_DOMAIN to .env.local first (README: Clerk setup)." >&2
  exit 1
fi

# 2. Infrastructure -------------------------------------------------------------
echo "Starting docker compose..."
docker compose up -d --wait convex-backend mailpit
docker compose up -d

# 3. Convex connection details ----------------------------------------------------
ADMIN_KEY=$(docker compose exec -T convex-backend ./generate_admin_key.sh | tail -n 1)
set_var .env.local CONVEX_SELF_HOSTED_URL "http://127.0.0.1:3210"
set_var .env.local CONVEX_SELF_HOSTED_ADMIN_KEY "$ADMIN_KEY"
set_var .env.local NEXT_PUBLIC_CONVEX_URL "http://127.0.0.1:3210"

# 4. Convex env vars + deploy -------------------------------------------------------
LENDLOOP_N8N_WEBHOOK_SECRET=$(get_var "$SECRETS" LENDLOOP_N8N_WEBHOOK_SECRET)
LENDLOOP_CONVEX_AUTOMATION_SECRET=$(get_var "$SECRETS" LENDLOOP_CONVEX_AUTOMATION_SECRET)
echo "Configuring Convex environment variables..."
npx convex env set CLERK_JWT_ISSUER_DOMAIN "$ISSUER" >/dev/null
# Inside the Docker network Convex reaches n8n by service name.
npx convex env set LENDLOOP_N8N_WEBHOOK_URL "http://n8n:5678/webhook/lendloop-loan-events" >/dev/null
npx convex env set LENDLOOP_N8N_WEBHOOK_SECRET "$LENDLOOP_N8N_WEBHOOK_SECRET" >/dev/null
npx convex env set LENDLOOP_CONVEX_AUTOMATION_SECRET "$LENDLOOP_CONVEX_AUTOMATION_SECRET" >/dev/null

echo "Deploying Convex functions..."
npx convex dev --once

# 5. n8n ------------------------------------------------------------------------------
./scripts/n8n-bootstrap.sh

cat <<EOF

Setup complete. Start the app with:  npm run dev

  App ............... http://localhost:3000
  Convex dashboard .. http://localhost:6791  (admin key is in .env.local)
  n8n ............... http://localhost:5678  (create a local owner account on first visit)
  Mailpit inbox ..... http://localhost:8025
EOF
