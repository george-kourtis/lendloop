import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import {
  activityRecipient,
  countOverlappingPending,
  isCancellable,
  isExpiredRequest,
  isUpcoming,
  otherSide,
} from "./loans";
import { eventFromNotifyKey, reminderTypeOf } from "./keys";
import {
  LOAN_ACTIVITY_READ,
  LOAN_ACTIVITY_SHOWN,
  type AutomationFailure,
  type LoanSide,
  type MemberFailure,
  type ReminderType,
} from "./constants";

/** Who a loan card is for: one side of the loan, or an admin (both). */
export type LoanViewer = LoanSide | "admin";

/**
 * A loan as its card shows it. Automation activity is filtered here, on the
 * server: a member gets the emails sent to them, with a member-safe failure
 * reason. A lender also sees the reminders sent to their borrower (pickup,
 * due soon, overdue), so they know the borrower was reminded, but only
 * whether each went out: never why one failed. A borrower never sees the
 * lender's emails. Admins get every row, with its recipient and the raw
 * failure code.
 *
 * While a loan is approved, each side also gets the other's email address
 * (`contact`), so they can arrange the hand-over. Not before (a request
 * shares nothing) and not after (the loan is over).
 */
export async function toLoanView(
  ctx: QueryCtx,
  loan: Doc<"loans">,
  today: string,
  viewer: LoanViewer,
) {
  const byLoan = () =>
    ctx.db
      .query("automationEvents")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id));
  const [tool, owner, borrower, newest, oldest, overlappingPending] =
    await Promise.all([
      ctx.db.get("tools", loan.toolId),
      ctx.db.get("users", loan.ownerId),
      ctx.db.get("users", loan.borrowerId),
      // Newest first: a long-overdue loan collects a reminder a day, and
      // ascending order would read the oldest rows and miss today's.
      byLoan().order("desc").take(LOAN_ACTIVITY_READ),
      // And the oldest: the request, approval, pickup and nudge emails come
      // first, so the daily overdue rows can't crowd them out.
      byLoan().order("asc").take(LOAN_ACTIVITY_READ),
      loan.status === "pending" ? countOverlappingPending(ctx, loan, today) : 0,
    ]);
  const rows = [...new Map([...newest, ...oldest].map((e) => [e._id, e]))]
    .map(([, e]) => e)
    .sort((a, b) => b.updatedAt - a.updatedAt);

  let seenOverdue = false;
  const activity = rows
    .map((e) => {
      // Which email this was, e.g. "loan.approved" (from
      // "notify:<id>:<event>"), or which reminder, e.g. "pickup_owner".
      const event =
        e.kind === "request_notification"
          ? eventFromNotifyKey(e.idempotencyKey)
          : undefined;
      const reminder =
        e.kind === "request_notification"
          ? undefined
          : reminderTypeOf(e.idempotencyKey, e.loanId);
      return {
        e,
        event,
        reminder,
        to: activityRecipient(loan, { event, reminder }),
      };
    })
    .filter(({ reminder, to }) => {
      if (!canSeeActivity(viewer, to, reminder)) return false;
      // The daily overdue reminder: only the latest one.
      if (reminder === "overdue") {
        if (seenOverdue) return false;
        seenOverdue = true;
      }
      return true;
    })
    .slice(0, LOAN_ACTIVITY_SHOWN)
    .map(({ e, event, reminder, to }) => ({
      kind: e.kind,
      event,
      reminder,
      to,
      status: e.status,
      at: e.updatedAt,
      failure:
        viewer === "admin" || e.failure === undefined
          ? e.failure
          : to === viewer
            ? memberFailure(e.failure)
            : "not_sent",
    }));

  const counterpart =
    viewer !== "admin" && loan.status === "approved"
      ? otherSide(viewer) === "lender"
        ? owner
        : borrower
      : null;

  return {
    _id: loan._id,
    status: loan.status,
    startDate: loan.startDate,
    endDate: loan.endDate,
    isOverdue: loan.status === "approved" && loan.endDate < today,
    // A pending request whose start date passed can only be declined (and
    // the daily loans.expire job closes it).
    isExpired: isExpiredRequest(loan, today),
    hasStarted: loan.startDate <= today,
    closedReason: loan.closedReason,
    // Approving this request will auto-decline these (shown as a warning).
    overlappingPending,
    // The server decides which actions apply, so the UI can't drift from it.
    cancellable: isCancellable(loan, today),
    withdrawable: viewer === "lender" && isUpcoming(loan, today),
    tool: {
      name: tool?.name ?? "Unknown tool",
      removed: tool?.removedAt !== undefined,
    },
    // Display names only. The one email address shared is the other
    // side's, while the loan is approved (see above).
    owner: {
      name: owner?.name ?? "Unknown",
      isTrustedLender: owner?.isTrustedLender ?? false,
    },
    borrower: { name: borrower?.name ?? "Unknown" },
    contact: counterpart?.email ? { email: counterpart.email } : undefined,
    activity,
  };
}

/**
 * Whether `viewer` sees an automation row sent to `to`: admins see all,
 * members their own, and lenders also their borrower's reminders.
 */
function canSeeActivity(
  viewer: LoanViewer,
  to: LoanSide | undefined,
  reminder: ReminderType | undefined,
): boolean {
  if (viewer === "admin" || to === viewer) return true;
  return viewer === "lender" && to === "borrower" && reminder !== undefined;
}

/** A failure as a member is told it: a bounce, or "not sent" for the rest. */
function memberFailure(failure: AutomationFailure): MemberFailure {
  return failure === "email_failed" ? "email_failed" : "not_sent";
}
