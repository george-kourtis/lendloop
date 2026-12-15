#!/usr/bin/env node
// Sends an HMAC-signed POST to a Convex automation endpoint, exactly like n8n
// does. Handy for testing the endpoints by hand.
//
//   node --env-file=.env.automation scripts/signed-request.mjs /automation/due-reminders '{}'
//   node --env-file=.env.automation scripts/signed-request.mjs /automation/due-reminders '{}' --stale
//   node --env-file=.env.automation scripts/signed-request.mjs /automation/due-reminders '{}' --bad-secret
//
// Reads LENDLOOP_CONVEX_AUTOMATION_SECRET from the environment and posts to
// CONVEX_SITE_URL (default http://127.0.0.1:3211).
import { createHmac } from "node:crypto";

const [path, body = "{}", ...flags] = process.argv.slice(2);
if (!path) {
  console.error(
    "Usage: signed-request.mjs <path> [jsonBody] [--stale] [--bad-secret]",
  );
  process.exit(1);
}

let secret = process.env.LENDLOOP_CONVEX_AUTOMATION_SECRET;
if (!secret) {
  console.error(
    "LENDLOOP_CONVEX_AUTOMATION_SECRET is not set (try node --env-file=.env.automation ...)",
  );
  process.exit(1);
}
if (flags.includes("--bad-secret")) secret = "not-the-real-secret";

const now = Math.floor(Date.now() / 1000);
const timestamp = String(flags.includes("--stale") ? now - 600 : now);
const signature =
  "v1=" +
  createHmac("sha256", secret)
    // Convex checks the signature covers this endpoint too (lib/hmac.ts).
    .update(`${timestamp}.POST ${path}.${body}`)
    .digest("hex");

const base = process.env.CONVEX_SITE_URL ?? "http://127.0.0.1:3211";
const res = await fetch(base + path, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-lendloop-timestamp": timestamp,
    "x-lendloop-signature": signature,
  },
  body,
});
// eslint-disable-next-line no-console -- CLI script: printing the response is its output
console.log(res.status, await res.text());
