import { v } from "convex/values";
import { internalQuery } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { addDays, daysBetween } from "./lib/dates";
import { eventFromNotifyKey, reminderTypeOf } from "./lib/keys";
import {
  ADMIN_DIGEST_LIST_LIMIT,
  ADMIN_DIGEST_WINDOW_MS,
  AUTOMATION_KINDS,
  MAX_BATCH_RESULTS,
  OVERDUE_OWNER_ALERT_DAYS,
} from "./lib/constants";

/**
 * The daily admin digest (POST /automation/admin-digest, n8n emails it to
 * the ops inbox). Lists what needs a person's attention:
 *  - failed:  automation rows that ended "failed" in the last 24 hours,
 *             including ones n8n never confirmed ("no_report")
 *  - overdue: approved loans OVERDUE_OWNER_ALERT_DAYS+ past their end date
 *             (the same threshold as the lender's overdue notice)
 *  - expired: requests closed as expired in the last 24 hours
 * Data minimisation: loan ids, tool names, dates and codes only, never the
 * names or emails of the people on a loan. Each list is capped at
 * ADMIN_DIGEST_LIST_LIMIT items; `count` is the full number (scans stop at
 * MAX_BATCH_RESULTS).
 */
export const adminDigest = internalQuery({
  args: { today: v.string(), now: v.number() },
  handler: async (ctx, { today, now }) => {
    const since = now - ADMIN_DIGEST_WINDOW_MS;
    const toolName = async (loanId: Id<"loans">) => {
      const loan = await ctx.db.get("loans", loanId);
      const tool = loan && (await ctx.db.get("tools", loan.toolId));
      return tool?.name ?? "a tool";
    };

    const failedRows: Doc<"automationEvents">[] = [];
    for (const kind of AUTOMATION_KINDS) {
      failedRows.push(
        ...(await ctx.db
          .query("automationEvents")
          .withIndex("by_kind_status_updatedAt", (q) =>
            q.eq("kind", kind).eq("status", "failed").gte("updatedAt", since),
          )
          .take(MAX_BATCH_RESULTS)),
      );
    }
    failedRows.sort((a, b) => b.updatedAt - a.updatedAt);
    const failed = await Promise.all(
      failedRows.slice(0, ADMIN_DIGEST_LIST_LIMIT).map(async (e) => ({
        loanId: e.loanId,
        toolName: await toolName(e.loanId),
        // e.g. "loan.approved" or "pickup_owner", from our own key format.
        what:
          eventFromNotifyKey(e.idempotencyKey) ??
          reminderTypeOf(e.idempotencyKey, e.loanId) ??
          e.kind,
        failure: e.failure ?? null,
        at: e.updatedAt,
      })),
    );

    const overdueLoans = await ctx.db
      .query("loans")
      .withIndex("by_status_endDate", (q) =>
        q
          .eq("status", "approved")
          .lte("endDate", addDays(today, -OVERDUE_OWNER_ALERT_DAYS)),
      )
      .take(MAX_BATCH_RESULTS);
    const overdue = await Promise.all(
      overdueLoans.slice(0, ADMIN_DIGEST_LIST_LIMIT).map(async (l) => ({
        loanId: l._id,
        toolName: await toolName(l._id),
        endDate: l.endDate,
        daysOverdue: daysBetween(l.endDate, today),
      })),
    );

    const expiredLoans = (
      await ctx.db
        .query("loans")
        .withIndex("by_status_decidedAt", (q) =>
          q.eq("status", "cancelled").gte("decidedAt", since),
        )
        .take(MAX_BATCH_RESULTS)
    ).filter((l) => l.closedReason === "expired");
    const expired = await Promise.all(
      expiredLoans.slice(0, ADMIN_DIGEST_LIST_LIMIT).map(async (l) => ({
        loanId: l._id,
        toolName: await toolName(l._id),
        startDate: l.startDate,
        endDate: l.endDate,
      })),
    );

    return {
      failed: { count: failedRows.length, items: failed },
      overdue: { count: overdueLoans.length, items: overdue },
      expired: { count: expiredLoans.length, items: expired },
    };
  },
});
