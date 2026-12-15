import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { activityKey, logActivity } from "./activity";
import { closingEntry, closingOf } from "./loans";
import { memberSearchText } from "./text";

/**
 * Per-row work of admin.backfill: rebuilds the activity log entries a row
 * implies and counts it. Entries use the same keys as the live writes, so
 * re-running the backfill (or running it after go-live) adds nothing twice.
 */

export const tally = v.object({
  users: v.number(),
  trustedLenders: v.number(),
  tools: v.number(),
  toolsActive: v.number(),
  loans: v.number(),
  activity: v.number(),
});
export type Tally = typeof tally.type;

export function emptyTally(): Tally {
  return {
    users: 0,
    trustedLenders: 0,
    tools: 0,
    toolsActive: 0,
    loans: 0,
    activity: 0,
  };
}

export async function backfillUser(
  ctx: MutationCtx,
  u: Doc<"users">,
  counts: Tally,
) {
  counts.users++;
  if (u.isTrustedLender) counts.trustedLenders++;
  const searchText = memberSearchText(u.name, u.email);
  if (u.searchText !== searchText)
    await ctx.db.patch("users", u._id, { searchText });
}

export async function backfillTool(
  ctx: MutationCtx,
  t: Doc<"tools">,
  counts: Tally,
) {
  counts.tools++;
  await logActivity(ctx, {
    type: "listing_created",
    actor: "user",
    actorId: t.ownerId,
    toolId: t._id,
    at: t._creationTime,
    key: activityKey.listingCreated(t._id),
  });
  if (t.removedAt === undefined) {
    counts.toolsActive++;
    return;
  }
  const byAdmin = t.removedBy !== undefined && t.removedBy !== t.ownerId;
  await logActivity(ctx, {
    type: byAdmin ? "listing_removed" : "listing_deleted",
    actor: byAdmin ? "admin" : "user",
    actorId: t.removedBy ?? t.ownerId,
    toolId: t._id,
    subjectId: byAdmin ? t.ownerId : undefined,
    at: t.removedAt,
    key: activityKey.listingRemoved(t._id),
  });
}

export async function backfillLoan(
  ctx: MutationCtx,
  l: Doc<"loans">,
  counts: Tally,
) {
  counts.loans++;
  await logActivity(ctx, {
    type: "loan_requested",
    actor: "user",
    actorId: l.borrowerId,
    loanId: l._id,
    toolId: l.toolId,
    at: l._creationTime,
    key: activityKey.loanRequested(l._id),
  });
  if (l.status === "returned" && l.returnedAt !== undefined) {
    const byAdmin = l.returnedBy !== undefined && l.returnedBy !== l.ownerId;
    await logActivity(ctx, {
      type: "loan_returned",
      actor: byAdmin ? "admin" : "user",
      actorId: l.returnedBy ?? l.ownerId,
      subjectId: byAdmin ? l.ownerId : undefined,
      loanId: l._id,
      toolId: l.toolId,
      at: l.returnedAt,
      key: activityKey.loanClosed(l._id),
    });
  }
  if (l.decidedAt === undefined) return;
  // A returned loan was approved first; decidedAt is still the approval.
  if (l.status === "approved" || l.status === "returned") {
    await logActivity(ctx, {
      type: "loan_approved",
      actor: "user",
      actorId: l.ownerId,
      loanId: l._id,
      toolId: l.toolId,
      at: l.decidedAt,
      key: activityKey.loanDecided(l._id),
    });
    return;
  }
  // Closed some other way: the same entry the live close wrote (see
  // CLOSINGS). Whether a cancelled loan was approved first isn't stored, so
  // only the closing entry can be rebuilt.
  const closing = closingOf(l);
  if (closing) await logActivity(ctx, closingEntry(l, closing, l.decidedAt));
}
