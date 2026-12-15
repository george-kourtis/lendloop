import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { closeAsNoReport, findEvent } from "./lib/automationEvents";
import { addDays, daysBetween } from "./lib/dates";
import { REMINDER_KIND, reminderKey } from "./lib/keys";
import {
  MAX_BATCH_RESULTS,
  OVERDUE_OWNER_ALERT_DAYS,
  PENDING_NUDGE_AFTER_MS,
  type ReminderType,
} from "./lib/constants";

/**
 * Daily reminders, n8n -> Convex. Everything here is `internal`: reached only
 * from http.ts after the HMAC check, or from convex/crons.ts.
 */

// A daily run (with n8n's retries) finishes well within this. A reminder
// claimed longer ago that n8n never reported on is offered again.
const REMINDER_CLAIM_MS = 60 * 60_000;
const STALE_CLAIM_BATCH = 100; // per reminder kind, per cron run

/**
 * Reminders the daily n8n workflow should send today (see REMINDER_TYPES):
 *  - overdue:   approved, end date passed (borrower, once per day)
 *  - overdue_owner: approved, OVERDUE_OWNER_ALERT_DAYS+ overdue (owner, once)
 *  - due_soon:  approved, started, ends today or tomorrow (borrower, once)
 *  - pickup / pickup_owner: approved, starts tomorrow (borrower and owner, once)
 *  - nudge:     pending for 48h+, not expired yet (owner, once)
 * Reminders already sent are left out; failed ones are offered again on the
 * next run while the loan still qualifies.
 *
 * Each reminder returned is claimed: its row is set to "queued" before n8n
 * sends it, and a claim younger than REMINDER_CLAIM_MS isn't handed out
 * again. So a manual "Run now" during the scheduled run can't email the
 * same reminder twice. A retry of the same run's fetch (same `claimId`, the
 * n8n execution id) gets its own claims back: if Convex claimed them but
 * the response never reached n8n, the retry still sends them. Without a
 * `claimId` there is no such retry. n8n's report then sets "sent"
 * (final) or "failed" (offered again next run). A claim n8n never reports
 * on is offered again once stale: at-least-once, so a crashed run doesn't
 * lose the reminder.
 *
 * Stops at a full batch, so the
 * one-day reminders (pickup, nudge, due_soon) are collected first: they'd be
 * lost if a backlog of overdue loans filled the batch.
 */
export const claimDueReminders = internalMutation({
  // `now` comes from the calling action, so tests can pin the clock.
  args: { today: v.string(), now: v.number(), claimId: v.optional(v.string()) },
  handler: async (ctx, { today, now, claimId }) => {
    const tomorrow = addDays(today, 1);
    const results: DueReminder[] = [];
    const full = () => results.length >= MAX_BATCH_RESULTS;

    const add = async (
      type: ReminderType,
      loan: Doc<"loans">,
      recipientId: Id<"users">,
    ) => {
      if (full()) return;
      const idempotencyKey = reminderKey(type, loan._id, today);
      const existing = await findEvent(ctx, idempotencyKey);
      if (existing?.status === "sent") return;
      const freshClaim =
        existing?.status === "queued" &&
        existing.updatedAt > now - REMINDER_CLAIM_MS;
      const ourClaim =
        freshClaim && claimId !== undefined && existing.claimId === claimId;
      if (freshClaim && !ourClaim) return; // another run is sending it
      const [tool, recipient] = await Promise.all([
        ctx.db.get("tools", loan.toolId),
        ctx.db.get("users", recipientId),
      ]);
      if (!recipient?.email) return;
      if (ourClaim) {
        // Handed out again to the same run: nothing new to record.
      } else if (existing) {
        await ctx.db.patch("automationEvents", existing._id, {
          status: "queued",
          attempts: existing.attempts + 1,
          failure: undefined,
          claimId,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("automationEvents", {
          loanId: loan._id,
          kind: REMINDER_KIND[type],
          idempotencyKey,
          status: "queued",
          attempts: 1,
          claimId,
          updatedAt: now,
        });
      }
      // Data minimisation: what the email needs, nothing more. In particular
      // no names or contact details of the other person on the loan.
      results.push({
        type,
        loanId: loan._id,
        idempotencyKey,
        toolName: tool?.name ?? "a tool",
        startDate: loan.startDate,
        endDate: loan.endDate,
        daysOverdue: Math.max(0, daysBetween(loan.endDate, today)),
        recipient: { name: recipient.name, email: recipient.email },
      });
    };

    // The three scans below read until the batch is full, not a fixed
    // number of rows: a capped read would silently skip a due reminder.
    // They stay small in practice (loans starting tomorrow, open requests
    // at most MAX_DAYS_AHEAD out, loans ending by tomorrow), and the batch
    // cap bounds what is written and returned.
    const startingTomorrow = ctx.db
      .query("loans")
      .withIndex("by_status_startDate", (q) =>
        q.eq("status", "approved").eq("startDate", tomorrow),
      );
    for await (const loan of startingTomorrow) {
      if (full()) break;
      await add("pickup", loan, loan.borrowerId);
      await add("pickup_owner", loan, loan.ownerId);
    }

    // Requests still waiting for an answer; expired ones (start date passed)
    // are closed by loans.expire instead.
    const waitedSince = now - PENDING_NUDGE_AFTER_MS;
    const waiting = ctx.db
      .query("loans")
      .withIndex("by_status_startDate", (q) =>
        q.eq("status", "pending").gte("startDate", today),
      );
    for await (const loan of waiting) {
      if (full()) break;
      if (loan._creationTime <= waitedSince) {
        await add("nudge", loan, loan.ownerId);
      }
    }

    // Ends today or tomorrow, and the tool is already with the borrower.
    const endingSoon = ctx.db
      .query("loans")
      .withIndex("by_status_endDate", (q) =>
        q
          .eq("status", "approved")
          .gte("endDate", today)
          .lte("endDate", tomorrow),
      );
    for await (const loan of endingSoon) {
      if (full()) break;
      if (loan.startDate <= today) {
        await add("due_soon", loan, loan.borrowerId);
      }
    }

    // Overdue last, longest overdue first. If they don't all fit, the ones
    // left out are the most recently overdue, which tomorrow's batch reaches
    // sooner than any other order would (newest first would skip the same
    // oldest loans every day).
    const overdue = ctx.db
      .query("loans")
      .withIndex("by_status_endDate", (q) =>
        q.eq("status", "approved").lt("endDate", today),
      );
    for await (const loan of overdue) {
      if (full()) break;
      await add("overdue", loan, loan.borrowerId);
      if (daysBetween(loan.endDate, today) >= OVERDUE_OWNER_ALERT_DAYS) {
        await add("overdue_owner", loan, loan.ownerId);
      }
    }
    return results;
  },
});

/**
 * Runs every 15 minutes (convex/crons.ts). Closes reminder claims n8n never
 * reported on (the run crashed or its report was lost) as failed
 * ("no_report"), once they are REMINDER_CLAIM_MS old. Without this, a
 * reminder whose day has passed (yesterday's overdue key, a pickup after the
 * loan started) would show "queued" on the loan forever. Closing it puts it
 * on the admin digest, and if the loan still qualifies the next daily run
 * offers it again, as it does any failed reminder.
 */
export const closeStaleReminderClaims = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const kinds = [...new Set(Object.values(REMINDER_KIND))];
    let closed = 0;
    for (const kind of kinds) {
      const stale = await ctx.db
        .query("automationEvents")
        .withIndex("by_kind_status_updatedAt", (q) =>
          q
            .eq("kind", kind)
            .eq("status", "queued")
            .lte("updatedAt", now - REMINDER_CLAIM_MS),
        )
        // The rest, if any, on the next run in 15 minutes.
        .take(STALE_CLAIM_BATCH);
      for (const e of stale) {
        await closeAsNoReport(ctx, e._id, now);
      }
      closed += stale.length;
    }
    if (closed > 0) {
      console.error(
        `REMINDER FAILED: n8n never confirmed ${closed} reminder(s)`,
      );
    }
    return { closed };
  },
});

type DueReminder = {
  type: ReminderType;
  loanId: Id<"loans">;
  idempotencyKey: string;
  toolName: string;
  startDate: string;
  endDate: string;
  daysOverdue: number;
  recipient: { name: string; email: string };
};
