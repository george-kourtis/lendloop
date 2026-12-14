import type { WithoutSystemFields } from "convex/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
  ACTIVITY_TYPES,
  type ActivityType,
  type AutomationStatus,
} from "./constants";
import { bumpCounter } from "./counters";
import { eventFromNotifyKey, reminderTypeOf } from "./keys";

/** An activity log row as callers write it: the category follows from the type. */
export type ActivityEntry = Omit<
  WithoutSystemFields<Doc<"activityLog">>,
  "category"
>;

/**
 * Adds an entry to the admin activity log, unless one with the same key
 * exists already (the backfill and live writes share keys, so running the
 * backfill twice, or after go-live, never duplicates an entry).
 */
export async function logActivity(ctx: MutationCtx, entry: ActivityEntry) {
  const existing = await ctx.db
    .query("activityLog")
    .withIndex("by_key", (q) => q.eq("key", entry.key))
    .first();
  if (existing) return false;
  await ctx.db.insert("activityLog", {
    ...entry,
    category: ACTIVITY_TYPES[entry.type],
  });
  await bumpCounter(ctx, "activity", 1);
  return true;
}

/** Keys for the entries that describe one fact about a row. */
export const activityKey = {
  listingCreated: (toolId: Id<"tools">) => `listing_created:${toolId}`,
  listingRemoved: (toolId: Id<"tools">) => `listing_removed:${toolId}`,
  loanRequested: (loanId: Id<"loans">) => `loan_requested:${loanId}`,
  loanDecided: (loanId: Id<"loans">) => `loan_decided:${loanId}`,
  // Cancelled, returned or closed by a listing removal. Separate from
  // loanDecided, so an approved loan keeps its approval entry too.
  loanClosed: (loanId: Id<"loans">) => `loan_closed:${loanId}`,
  // A badge can be granted and revoked many times: one entry per change.
  badgeChanged: (userId: Id<"users">, at: number) => `badge:${userId}:${at}`,
  automation: (eventId: Id<"automationEvents">, status: AutomationStatus) =>
    `automation:${eventId}:${status}`,
};

/** Activity type for an automation run's final status, if it is final. */
export function automationActivityType(
  status: AutomationStatus,
): ActivityType | null {
  switch (status) {
    case "sent":
      return "automation_sent";
    case "failed":
      return "automation_failed";
    case "skipped":
      return "automation_skipped";
    case "queued":
      return null;
  }
}

/** Logs an automation event by id, reading its current (just written) row. */
export async function logAutomationById(
  ctx: MutationCtx,
  id: Id<"automationEvents">,
) {
  const row = await ctx.db.get("automationEvents", id);
  if (!row) throw new Error(`Automation event ${id} not found`);
  await logAutomation(ctx, row);
}

/**
 * Logs an automation run once it reaches a final status. A run that failed
 * and later went through (after a re-send) gets both entries.
 */
export async function logAutomation(
  ctx: MutationCtx,
  row: Doc<"automationEvents">,
) {
  const type = automationActivityType(row.status);
  if (!type) return;
  const what =
    row.kind === "request_notification"
      ? eventFromNotifyKey(row.idempotencyKey)
      : reminderTypeOf(row.idempotencyKey, row.loanId);
  await logActivity(ctx, {
    type,
    actor: "automation",
    loanId: row.loanId,
    detail: what ?? row.kind,
    failure: row.status === "failed" ? row.failure : undefined,
    at: row.updatedAt,
    key: activityKey.automation(row._id, row.status),
  });
}
