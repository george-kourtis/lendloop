import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { upsertEvent } from "./lib/automationEvents";
import { REMINDER_KIND, isNotifyKeyFor, reminderTypeOf } from "./lib/keys";
import type { AutomationKind } from "./lib/constants";

/**
 * Status report from n8n for a loan event email or a reminder. The kind is
 * derived from the idempotency key (our own format), and the key must
 * belong to the loan, so a caller can't write to another loan's history.
 */
export const recordReport = internalMutation({
  args: {
    source: v.union(v.literal("notification"), v.literal("reminder")),
    loanId: v.string(),
    idempotencyKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
  },
  handler: async (ctx, args) => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    if (!loanId || !(await ctx.db.get("loans", loanId))) {
      return { ok: false as const, error: "unknown_loan" };
    }
    let kind: AutomationKind | undefined;
    if (args.source === "notification") {
      if (isNotifyKeyFor(args.idempotencyKey, loanId))
        kind = "request_notification";
    } else {
      const type = reminderTypeOf(args.idempotencyKey, loanId);
      if (type) kind = REMINDER_KIND[type];
    }
    if (!kind) return { ok: false as const, error: "invalid_idempotency_key" };
    const result = await upsertEvent(ctx, {
      loanId,
      kind,
      idempotencyKey: args.idempotencyKey,
      status: args.status,
      // The only failure n8n reports is that the email could not be sent.
      failure: args.status === "failed" ? "email_failed" : undefined,
    });
    return { ok: true as const, ...result };
  },
});
