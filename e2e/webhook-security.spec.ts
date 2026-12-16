import { createHmac, randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";

/*
 * Signature checks on the e2e stack's automation endpoints (README
 * "Security and data minimisation"). Correctly signed calls are covered by
 * the automation tests, which run the real n8n workflows; these only send
 * calls that must be refused, so they never need the shared secret.
 */

const CONVEX_SITE = "http://127.0.0.1:3311";
const N8N_WEBHOOK = "http://localhost:5679/webhook/lendloop-loan-events";

const ENDPOINTS = [
  `${CONVEX_SITE}/automation/due-reminders`,
  `${CONVEX_SITE}/automation/admin-digest`,
  `${CONVEX_SITE}/automation/reminders`,
  `${CONVEX_SITE}/automation/notifications`,
  N8N_WEBHOOK,
];

/** Headers signed with a random secret: well formed, but not the real one. */
function wrongSignature(body: string, ageSeconds = 0) {
  const timestamp = String(Math.floor(Date.now() / 1000) - ageSeconds);
  const signature =
    "v1=" +
    createHmac("sha256", randomBytes(32))
      .update(`${timestamp}.${body}`)
      .digest("hex");
  return {
    "x-lendloop-timestamp": timestamp,
    "x-lendloop-signature": signature,
  };
}

// Plain HTTP, no browser: tagged so only the desktop project runs it.
test.describe("signature checks", { tag: "@desktop-only" }, () => {
  for (const url of ENDPOINTS) {
    test(`refuses unsigned and wrongly signed calls: ${new URL(url).pathname}`, async ({
      request,
    }) => {
      const body = "{}";
      const headers = { "content-type": "application/json" };
      const cases = {
        unsigned: headers,
        "wrong secret": { ...headers, ...wrongSignature(body) },
        "stale and wrong": { ...headers, ...wrongSignature(body, 600) },
        "malformed signature": {
          ...headers,
          "x-lendloop-timestamp": String(Math.floor(Date.now() / 1000)),
          "x-lendloop-signature": "v1=00",
        },
      };
      for (const [name, h] of Object.entries(cases)) {
        const res = await request.post(url, { headers: h, data: body });
        expect(res.status(), name).toBe(401);
        // A fixed answer: nothing about why it was refused.
        expect(await res.text(), name).toBe('{"error":"unauthorized"}');
      }
    });
  }
});
