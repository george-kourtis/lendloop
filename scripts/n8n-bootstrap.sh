#!/usr/bin/env bash
# Creates the LendLoop credentials in the local n8n container, then imports
# the workflows and activates them. Safe to re-run: imports overwrite by id,
# so re-running also picks up new secrets from .env.automation.
#
#   --credentials-only   only (re)create the credentials
#
# Credentials (n8n stores them encrypted with its key file):
#   - Mailpit SMTP (local): no password, Mailpit is a local mail catcher.
#   - two Crypto credentials holding the HMAC secrets from .env.automation.
#     Crypto nodes sign and verify with them; Code nodes can't read
#     credentials, and the secrets are not in n8n's environment.
set -euo pipefail
cd "$(dirname "$0")/.."

credentials_only=false
[ "${1:-}" = "--credentials-only" ] && credentials_only=true

SECRETS=.env.automation
get_var() { grep -E "^$2=" "$1" 2>/dev/null | head -1 | cut -d= -f2- || true; }
LENDLOOP_N8N_WEBHOOK_SECRET=$(get_var "$SECRETS" LENDLOOP_N8N_WEBHOOK_SECRET)
LENDLOOP_CONVEX_AUTOMATION_SECRET=$(get_var "$SECRETS" LENDLOOP_CONVEX_AUTOMATION_SECRET)
for key in LENDLOOP_N8N_WEBHOOK_SECRET LENDLOOP_CONVEX_AUTOMATION_SECRET; do
  if [ -z "${!key}" ] || [ "${!key}" = "replace-me" ]; then
    echo "$key is not set in $SECRETS (run npm run setup)." >&2
    exit 1
  fi
done
export LENDLOOP_N8N_WEBHOOK_SECRET LENDLOOP_CONVEX_AUTOMATION_SECRET

compose() { docker compose "$@"; }

echo "Waiting for n8n..."
healthy=false
for _ in $(seq 1 60); do
  if compose exec -T n8n wget -qO- http://localhost:5678/healthz >/dev/null 2>&1; then
    healthy=true
    break
  fi
  sleep 2
done
if [ "$healthy" != true ]; then
  echo "n8n did not become healthy within 2 minutes. Check: docker compose logs n8n" >&2
  exit 1
fi

echo "Creating credentials..."
# Built on the host from the environment (not the command line, which other
# processes can see), and written to a private file that is removed again
# whether or not the import works.
node -e '
const e = process.env;
process.stdout.write(JSON.stringify([
  {
    id: "lendloopMailpit1",
    name: "Mailpit SMTP (local)",
    type: "smtp",
    data: { user: "", password: "", host: "mailpit", port: 1025, secure: false, disableStartTls: true },
  },
  {
    id: "lendloopHmacOut1",
    name: "LendLoop HMAC: n8n to Convex",
    type: "crypto",
    data: { hmacSecret: e.LENDLOOP_CONVEX_AUTOMATION_SECRET },
  },
  {
    id: "lendloopHmacIn01",
    name: "LendLoop HMAC: Convex to n8n",
    type: "crypto",
    data: { hmacSecret: e.LENDLOOP_N8N_WEBHOOK_SECRET },
  },
]));
' | compose exec -T n8n sh -c '
  f=/tmp/lendloop-credentials.json
  umask 077
  cat > "$f"
  n8n import:credentials --input="$f"; status=$?
  rm -f "$f"
  exit $status
'

if [ "$credentials_only" = true ]; then
  echo "n8n credentials updated."
  exit 0
fi

echo "Importing workflows..."
compose exec -T n8n n8n import:workflow --separate --input=/workflows

for id in lendloopErrAlert lendloopLoanEvnt lendloopOverdue1 lendloopDigest01; do
  compose exec -T n8n n8n publish:workflow --id="$id"
done

# Restart so the published versions are definitely the ones running.
compose restart n8n >/dev/null
echo "n8n is ready at http://localhost:5678 (workflows active)."
