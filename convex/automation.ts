import { v } from "convex/values";
import {
  env,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { signedHeaders } from "./lib/hmac";
import {
  closeAsNoReport,
  findEvent,
  upsertEvent,
} from "./lib/automationEvents";
import { eventFromNotifyKey, notifyKey } from "./lib/keys";
import { memberOn, notificationRecipient } from "./lib/loans";
import {
  EVENT_STATUS,
  automationFailureValidator,
  automationKindValidator,
  automationStatusValidator,
  loanEventValidator,
  type AutomationFailure,
  type AutomationStatus,
} from "./lib/constants";

/**
 * Everything here is `internal`: not callable from the browser. Only other
 * Convex functions (mutations scheduling work, HTTP actions after a valid
 * HMAC check) can reach it.
 *
 * Notification flow (Convex -> n8n -> Convex):
 *   1. A mutation schedules sendLoanEvent (only runs if the mutation commits).
 *   2. sendLoanEvent records "queued" and POSTs the signed event to n8n.
 *   3. n8n verifies it and answers 202 straight away, then sends the email.
 *   4. n8n reports "sent" or "failed" back (POST /automation/notifications).
 * n8n answering before it emails means a slow mail server can never make
 * Convex time out and retry an email that is still being sent.
 */

// Delays before attempts 2..5. Long enough to ride out an n8n restart.
const RETRY_DELAYS_MS = [10_000, 60_000, 10 * 60_000, 60 * 60_000];
const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;

// Safety net for what the retries above can't see (automation.redrive):
// a notification n8n accepted (202) but never reported on, e.g. because it
// crashed mid-run, or one that ran out of retries during a long outage.
const STALLED_AFTER_MS = 15 * 60_000;
const REDRIVE_WINDOW_MS = 24 * 60 * 60_000; // older than this: too late to send
const MAX_TOTAL_ATTEMPTS = MAX_ATTEMPTS + 3; // a few extra tries, then stop
const REDRIVE_FAILURES: AutomationFailure[] = ["n8n_unreachable", "n8n_error"];
const REDRIVE_BATCH = 100; // rows re-sent (or closed) per run
// Failed rows read per run, re-sendable or not. Rows that can't be re-sent
// (a bounced email, a retry chain still running) stay in the window for a
// day, so the batch is filled from up to this many rows, not the first 100.
const REDRIVE_SCAN = 2000;
const REQUEST_TIMEOUT_MS = 10_000;
const PAYLOAD_VERSION = 1;

// --- Convex -> n8n: loan event notifications ---------------------------------

export const sendLoanEvent = internalAction({
  args: {
    loanId: v.id("loans"),
    event: loanEventValidator,
    attempt: v.number(),
  },
  handler: async (ctx, args) => {
    const idempotencyKey = notifyKey(args.loanId, args.event);
    const data = await ctx.runQuery(internal.automation.loanEventData, {
      loanId: args.loanId,
      event: args.event,
      idempotencyKey,
    });
    if (!data || data.alreadySent) return;

    const record = (status: AutomationStatus, failure?: AutomationFailure) =>
      ctx.runMutation(internal.automation.recordEvent, {
        loanId: args.loanId,
        kind: "request_notification",
        idempotencyKey,
        status,
        attempts: args.attempt,
        failure,
      });

    // A retry can run up to an hour later. If the loan has moved on since
    // (cancelled, approved, ...), this email would be stale or arrive out of
    // order, so record it as skipped instead of sending it.
    if (data.loanStatus !== EVENT_STATUS[args.event]) {
      await record("skipped");
      return;
    }

    const url = env.LENDLOOP_N8N_WEBHOOK_URL;
    const secret = env.LENDLOOP_N8N_WEBHOOK_SECRET;
    if (!url || !secret) {
      console.error(
        "n8n webhook is not configured (LENDLOOP_N8N_WEBHOOK_URL/SECRET)",
      );
      await record("failed", "not_configured");
      return;
    }

    // Data minimisation: only what the email needs. No counterparty identity,
    // no owner contact details, no tool description.
    const rawBody = JSON.stringify({
      // Payload format version: n8n rejects versions it doesn't know (400),
      // so a format change can't be half-understood.
      version: PAYLOAD_VERSION,
      eventId: idempotencyKey, // n8n skips events it has already emailed
      event: args.event,
      loanId: args.loanId,
      toolName: data.toolName,
      startDate: data.startDate,
      endDate: data.endDate,
      recipient: { name: data.recipient.name, email: data.recipient.email },
    });

    // Recorded before sending, so n8n's later "sent"/"failed" report always
    // lands after it (and "sent" is never downgraded anyway).
    await record("queued");

    let failure: AutomationFailure;
    let retryable = true;
    let reason: string; // for logs only; may contain hostnames
    try {
      const res = await fetchWithTimeout(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(await signedHeaders(secret, rawBody)),
        },
        body: rawBody,
      });
      if (res.ok) return; // accepted; n8n reports the email outcome itself
      reason = `n8n responded ${res.status}`;
      // n8n answers 404 while its webhooks aren't registered yet (it is
      // restarting, or the workflow is being re-published): it isn't
      // reachable yet, so retry it (and re-send it later) like a network error.
      failure =
        res.status === 404
          ? "n8n_unreachable"
          : res.status >= 500
            ? "n8n_error"
            : "n8n_rejected";
      // Other 4xx (e.g. 401 bad signature) won't fix itself, except 408/429.
      retryable =
        res.status >= 500 ||
        res.status === 404 ||
        res.status === 408 ||
        res.status === 429;
    } catch (err) {
      reason = `n8n unreachable: ${err instanceof Error ? err.message : String(err)}`;
      failure = "n8n_unreachable";
    }

    await record("failed", failure);
    // A delay exists for every attempt before the last (MAX_ATTEMPTS).
    const retryDelay = retryable
      ? RETRY_DELAYS_MS[args.attempt - 1]
      : undefined;
    if (retryDelay !== undefined) {
      console.warn(
        `${reason}; retrying ${idempotencyKey} (attempt ${args.attempt + 1}/${MAX_ATTEMPTS})`,
      );
      await ctx.scheduler.runAfter(
        retryDelay,
        internal.automation.sendLoanEvent,
        { ...args, attempt: args.attempt + 1 },
      );
    } else {
      // Final failure: loud in the logs, and visible on the loan in the app.
      console.error(
        `NOTIFICATION FAILED: ${reason}; gave up on ${idempotencyKey} after ${args.attempt} attempt(s)`,
      );
    }
  },
});

/**
 * Runs every 15 minutes (convex/crons.ts). Re-sends notifications that
 * stalled: still "queued" 15+ minutes after n8n accepted them (n8n never
 * reported back), or "failed" because n8n was unreachable/erroring after
 * all automatic retries. Safe to repeat: n8n skips events it already
 * emailed, a stale event is skipped (see sendLoanEvent), and each row gets
 * at most a few extra tries within 24 hours. Rows are never deleted: the
 * same row is updated (attempts, status), so the loan's history stays
 * readable. The final give-up is logged as NOTIFICATION FAILED, and a row
 * still "queued" is closed as failed ("no_report") so the loan doesn't show
 * "queued" forever.
 */
export const redrive = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const inWindow = (status: AutomationStatus, olderThan: number) =>
      ctx.db
        .query("automationEvents")
        .withIndex("by_kind_status_updatedAt", (q) =>
          q
            .eq("kind", "request_notification")
            .eq("status", status)
            .gt("updatedAt", now - REDRIVE_WINDOW_MS)
            .lt("updatedAt", now - olderThan),
        );
    // Queued rows leave the window once handled (re-sent rows get a new
    // updatedAt, abandoned ones become "failed"), so the first rows will do.
    const stalled = await inWindow("queued", STALLED_AFTER_MS).take(
      REDRIVE_BATCH,
    );

    // Still "queued" but out of tries, or too old to send: n8n never
    // confirmed it, and we won't try again.
    const tooOld = await ctx.db
      .query("automationEvents")
      .withIndex("by_kind_status_updatedAt", (q) =>
        q
          .eq("kind", "request_notification")
          .eq("status", "queued")
          .lte("updatedAt", now - REDRIVE_WINDOW_MS),
      )
      .take(REDRIVE_BATCH);
    const abandoned = [
      ...stalled.filter((e) => e.attempts >= MAX_TOTAL_ATTEMPTS),
      ...tooOld,
    ];
    for (const e of abandoned) {
      await closeAsNoReport(ctx, e._id, now);
      console.error(
        `NOTIFICATION FAILED: n8n never confirmed ${e.idempotencyKey} after ${e.attempts} attempt(s)`,
      );
    }

    // Failed rows only once their own retry chain has finished, and only
    // n8n outages (not bounces). Filtered while reading, so rows that don't
    // qualify can't fill the batch and hide ones that do.
    const gaveUp: Doc<"automationEvents">[] = [];
    let scanned = 0;
    for await (const e of inWindow("failed", 0)) {
      if (gaveUp.length >= REDRIVE_BATCH || ++scanned > REDRIVE_SCAN) break;
      if (
        e.attempts >= MAX_ATTEMPTS &&
        e.attempts < MAX_TOTAL_ATTEMPTS &&
        e.failure !== undefined &&
        REDRIVE_FAILURES.includes(e.failure)
      ) {
        gaveUp.push(e);
      }
    }

    let scheduled = 0;
    for (const e of [...stalled, ...gaveUp]) {
      if (e.attempts >= MAX_TOTAL_ATTEMPTS) continue;
      const event = eventFromNotifyKey(e.idempotencyKey);
      const loan = await ctx.db.get("loans", e.loanId);
      if (!event || !loan) continue;
      // Mark it as being retried now, so the next run doesn't pick it up again.
      await ctx.db.patch("automationEvents", e._id, { updatedAt: now });
      await ctx.scheduler.runAfter(0, internal.automation.sendLoanEvent, {
        loanId: e.loanId,
        event,
        attempt: e.attempts + 1,
      });
      scheduled++;
    }
    if (scheduled > 0) {
      console.warn(`Re-sending ${scheduled} stalled notification(s)`);
    }
    return { scheduled, abandoned: abandoned.length };
  },
});

export const loanEventData = internalQuery({
  args: {
    loanId: v.id("loans"),
    event: loanEventValidator,
    idempotencyKey: v.string(),
  },
  handler: async (ctx, { loanId, event, idempotencyKey }) => {
    const existing = await findEvent(ctx, idempotencyKey);
    const loan = await ctx.db.get("loans", loanId);
    if (!loan) return null;
    // Who the event is for follows from the loan (notificationRecipient), so
    // a first send and a re-send always email the same person.
    const recipient = await ctx.db.get(
      "users",
      memberOn(loan, notificationRecipient(loan, event)),
    );
    if (!recipient) return null;
    const tool = await ctx.db.get("tools", loan.toolId);
    return {
      alreadySent: existing?.status === "sent",
      loanStatus: loan.status,
      toolName: tool?.name ?? "a tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipient: { name: recipient.name, email: recipient.email },
    };
  },
});

export const recordEvent = internalMutation({
  args: {
    loanId: v.id("loans"),
    kind: automationKindValidator,
    idempotencyKey: v.string(),
    status: automationStatusValidator,
    attempts: v.number(),
    failure: v.optional(automationFailureValidator),
  },
  handler: (ctx, args) => upsertEvent(ctx, args),
});

async function fetchWithTimeout(url: string, init: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
