import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { logAutomationById } from "./activity";
import type {
  AutomationFailure,
  AutomationKind,
  AutomationStatus,
} from "./constants";

/** The automation row for an idempotency key (one row per key). */
export function findEvent(ctx: QueryCtx, idempotencyKey: string) {
  return ctx.db
    .query("automationEvents")
    .withIndex("by_idempotencyKey", (q) =>
      q.eq("idempotencyKey", idempotencyKey),
    )
    .unique();
}

/**
 * Idempotent write: one row per idempotency key.
 *  - no row yet        -> insert
 *  - row is "sent"     -> no-op, reported as a duplicate (never downgraded)
 *  - otherwise         -> updated (a later attempt or report wins)
 * Convex mutations are transactional, so concurrent retries can't create two
 * rows for the same key.
 */
export async function upsertEvent(
  ctx: MutationCtx,
  args: {
    loanId: Id<"loans">;
    kind: AutomationKind;
    idempotencyKey: string;
    status: AutomationStatus;
    attempts?: number;
    failure?: AutomationFailure;
  },
): Promise<{ duplicate: boolean }> {
  const existing = await findEvent(ctx, args.idempotencyKey);
  const now = Date.now();
  if (!existing) {
    const id = await ctx.db.insert("automationEvents", {
      loanId: args.loanId,
      kind: args.kind,
      idempotencyKey: args.idempotencyKey,
      status: args.status,
      attempts: args.attempts ?? 1,
      failure: args.failure,
      updatedAt: now,
    });
    await logAutomationById(ctx, id);
    return { duplicate: false };
  }
  if (existing.status === "sent") return { duplicate: true };
  await ctx.db.patch("automationEvents", existing._id, {
    status: args.status,
    attempts: args.attempts ?? existing.attempts,
    failure: args.failure,
    updatedAt: now,
  });
  // Logged once per final status (the key includes it), so repeated
  // "failed" reports for one email don't flood the log.
  await logAutomationById(ctx, existing._id);
  return { duplicate: false };
}

/**
 * Gives up on a row n8n accepted (or a reminder it claimed) but never
 * reported on: closed as failed ("no_report"), so the loan doesn't show
 * "queued" forever and the row reaches the admin digest.
 */
export async function closeAsNoReport(
  ctx: MutationCtx,
  id: Id<"automationEvents">,
  now: number,
) {
  await ctx.db.patch("automationEvents", id, {
    status: "failed",
    failure: "no_report",
    updatedAt: now,
  });
  await logAutomationById(ctx, id);
}
