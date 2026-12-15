import { httpRouter } from "convex/server";
import { env, httpAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verify } from "./lib/hmac";
import { todayUtc } from "./lib/dates";
import { CLAIM_ID_PATTERN } from "./lib/constants";

/**
 * Machine-to-machine endpoints for n8n. There is no user session here, so the
 * HMAC signature IS the authorization: every request must be signed with
 * LENDLOOP_CONVEX_AUTOMATION_SECRET for this endpoint ("POST <path>") and be
 * less than 5 minutes old (lib/hmac.ts).
 */

const MAX_BODY_BYTES = 16 * 1024;

const http = httpRouter();

/**
 * The reminders the daily n8n workflow should email today. Each one is
 * claimed as it is handed out, so an overlapping run doesn't get it again.
 * The body may carry `runId` (the n8n execution id): a retried call with the
 * same id gets that run's claims back (see reminders.claimDueReminders).
 */
signedRoute("/automation/due-reminders", async (ctx, body) => {
  const runId =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>).runId
      : undefined;
  if (
    runId !== undefined &&
    (typeof runId !== "string" || !CLAIM_ID_PATTERN.test(runId))
  ) {
    return json(400, { error: "invalid_body" });
  }
  const now = Date.now();
  const today = todayUtc(now);
  const reminders = await ctx.runMutation(
    internal.reminders.claimDueReminders,
    { today, now, claimId: runId },
  );
  return json(200, { date: today, reminders });
});

/** What needs an admin's attention today (the daily ops digest). */
signedRoute("/automation/admin-digest", async (ctx) => {
  const now = Date.now();
  const today = todayUtc(now);
  const digest = await ctx.runQuery(internal.adminDigest.adminDigest, {
    today,
    now,
  });
  return json(200, { date: today, ...digest });
});

/** n8n reports whether a reminder email went out (idempotent per key). */
signedRoute("/automation/reminders", (ctx, body) =>
  recordReport(ctx, body, "reminder"),
);

/** n8n reports whether a loan event email went out (idempotent per event). */
signedRoute("/automation/notifications", (ctx, body) =>
  recordReport(ctx, body, "notification"),
);

export default http;

// --- helpers -----------------------------------------------------------------

/**
 * A POST endpoint that only answers requests signed for it: the signature
 * must cover "POST <path>", so a request signed for one endpoint is refused
 * by every other one.
 */
function signedRoute(
  path: string,
  handler: (ctx: ActionCtx, body: unknown) => Promise<Response>,
) {
  http.route({
    path,
    method: "POST",
    handler: signedEndpoint(`POST ${path}`, handler),
  });
}

function signedEndpoint(
  target: string,
  handler: (ctx: ActionCtx, body: unknown) => Promise<Response>,
) {
  return httpAction(async (ctx, request) => {
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
      return json(413, { error: "payload_too_large" });
    }
    // Verify the exact bytes received, before parsing.
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES)
      return json(413, { error: "payload_too_large" });

    const result = await verify({
      secret: env.LENDLOOP_CONVEX_AUTOMATION_SECRET,
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
      rawBody,
      target,
    });
    if (!result.ok) {
      // The reason is logged for operators but not returned to the caller.
      console.warn(`Rejected automation request: ${result.reason}`);
      return json(401, { error: "unauthorized" });
    }

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return json(400, { error: "invalid_json" });
    }
    // Convex types an httpAction's ctx with `any` for the data model; it is
    // the same runtime object as ActionCtx.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    return handler(ctx, body);
  });
}

async function recordReport(
  ctx: ActionCtx,
  body: unknown,
  source: "notification" | "reminder",
) {
  const input = parseReport(body);
  if (!input) return json(400, { error: "invalid_body" });
  const result = await ctx.runMutation(
    internal.automationReports.recordReport,
    {
      source,
      ...input,
    },
  );
  if (!result.ok) return json(422, { error: result.error });
  // 200 for both first write and duplicate: the caller's goal is met either way.
  return json(200, { ok: true, duplicate: result.duplicate });
}

function parseReport(body: unknown) {
  if (typeof body !== "object" || body === null) return null;
  const { loanId, idempotencyKey, status } = body as Record<string, unknown>;
  if (typeof loanId !== "string" || typeof idempotencyKey !== "string")
    return null;
  if (status !== "sent" && status !== "failed") return null;
  return { loanId, idempotencyKey, status } as const;
}

function json(status: number, data: unknown) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}
