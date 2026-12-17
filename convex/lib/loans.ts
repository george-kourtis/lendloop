import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { rangesOverlap } from "./dates";
import { activityKey, logActivity, type ActivityEntry } from "./activity";
import {
  MAX_LOANS_PER_TOOL_READ,
  REMINDER_RECIPIENT,
  type ActivityType,
  type ClosedReason,
  type LoanEvent,
  type LoanSection,
  type LoanSide,
  type ReminderType,
} from "./constants";

/**
 * A borrower has at most one open pending request per tool, plus at most a
 * few expired ones the daily loans.expire job hasn't closed yet.
 */
const MAX_MY_PENDING_PER_TOOL = 20;

type OpenStatus = "pending" | "approved";

/**
 * A tool's loans in one status, e.g. its approved (not yet returned) loans.
 * Read in full, so only from mutations: removing a listing must cancel every
 * open loan, approving must decline every overlapping request, and a booking
 * check that misses a loan would double-book the tool.
 */
function loansForTool(
  ctx: MutationCtx,
  toolId: Id<"tools">,
  status: OpenStatus,
) {
  // Mutation only (see above): a capped read would let the callers skip a
  // loan they must see. One tool's open loans are a handful.
  // eslint-disable-next-line @convex-dev/no-collect-in-query
  return ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) =>
      q.eq("toolId", toolId).eq("status", status),
    )
    .collect();
}

/** The same loans, capped, for queries that only display them. */
function loansForToolRead(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  status: OpenStatus,
) {
  return ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) =>
      q.eq("toolId", toolId).eq("status", status),
    )
    .take(MAX_LOANS_PER_TOOL_READ);
}

/** Loans that still involve the tool: pending requests and approved loans. */
export async function openLoansForTool(ctx: MutationCtx, toolId: Id<"tools">) {
  const [pending, approved] = await Promise.all([
    loansForTool(ctx, toolId, "pending"),
    loansForTool(ctx, toolId, "approved"),
  ]);
  return [...pending, ...approved];
}

/**
 * Whether the tool has an approved loan that isn't over yet: upcoming, in
 * progress or overdue. One row is enough to answer, so a single indexed read.
 */
export async function hasApprovedLoan(ctx: QueryCtx, toolId: Id<"tools">) {
  const loan = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) =>
      q.eq("toolId", toolId).eq("status", "approved"),
    )
    .first();
  return loan !== null;
}

/** Other pending requests for the same tool whose dates overlap `loan`. */
export async function overlappingPendingLoans(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  today: string,
) {
  const pending = await loansForTool(ctx, loan.toolId, "pending");
  return pending.filter((l) => overlapsPending(l, loan, today));
}

/** How many such requests there are, to show on a request (capped read). */
export async function countOverlappingPending(
  ctx: QueryCtx,
  loan: Doc<"loans">,
  today: string,
) {
  const pending = await loansForToolRead(ctx, loan.toolId, "pending");
  return pending.filter((l) => overlapsPending(l, loan, today)).length;
}

function overlapsPending(
  other: Doc<"loans">,
  loan: Doc<"loans">,
  today: string,
) {
  // Expired requests are left to loans.expire, which closes them as expired
  // (not "declined") and sends the expiry emails instead.
  return (
    other._id !== loan._id &&
    rangesOverlap(other, loan) &&
    !isExpiredRequest(other, today)
  );
}

/**
 * A pending request expires once its start date has passed: nobody answered
 * in time, so it can't happen as asked. The daily loans.expire job then
 * closes it; until it runs, everything treats it as expired already.
 */
export function isExpiredRequest(loan: Doc<"loans">, today: string): boolean {
  return loan.status === "pending" && loan.startDate < today;
}

/**
 * The viewer's open pending request for a tool, if any (max one, see
 * loans.request). Expired requests (see isExpiredRequest) don't count: they
 * can no longer be approved, so they mustn't block asking again.
 */
export async function findMyPendingRequest(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  borrowerId: Id<"users">,
  today: string,
) {
  const mine = await ctx.db
    .query("loans")
    .withIndex("by_tool_status_borrower", (q) =>
      q
        .eq("toolId", toolId)
        .eq("status", "pending")
        .eq("borrowerId", borrowerId),
    )
    // Newest first: an open request is newer than any expired one.
    .order("desc")
    .take(MAX_MY_PENDING_PER_TOOL);
  return mine.find((l) => l.startDate >= today) ?? null;
}

/**
 * An approved loan whose dates clash with `range`, if any. An overdue loan
 * (end date passed, not returned yet) still has the tool, so it counts as
 * running until today: nobody can book the tool for today until the lender
 * marks it returned.
 */
export async function findOverlappingApprovedLoan(
  ctx: MutationCtx,
  toolId: Id<"tools">,
  range: { startDate: string; endDate: string },
  today: string,
  excludeLoanId?: Id<"loans">,
): Promise<Doc<"loans"> | null> {
  const approved = await loansForTool(ctx, toolId, "approved");
  return (
    approved.find(
      (l) =>
        l._id !== excludeLoanId &&
        rangesOverlap(
          {
            startDate: l.startDate,
            endDate: l.endDate < today ? today : l.endDate,
          },
          range,
        ),
    ) ?? null
  );
}

/**
 * Availability is derived from approved loans, never stored, so it can't
 * drift out of sync. A tool is "on loan" once an approved loan has started
 * and until the owner marks it returned (this includes overdue loans).
 */
export async function getAvailability(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  today: string,
) {
  const approved = await loansForToolRead(ctx, toolId, "approved");
  const onLoan = approved.some((l) => l.startDate <= today);
  const bookings = approved
    .filter((l) => l.endDate >= today)
    .map((l) => ({ startDate: l.startDate, endDate: l.endDate }))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  return {
    status: onLoan ? ("on_loan" as const) : ("available" as const),
    bookings,
  };
}

/**
 * Queue a notification for n8n. Scheduling from inside the mutation means it
 * only runs if the mutation commits: no email for a change that rolled back.
 * Who gets it follows from the event and the loan (notificationRecipient),
 * so first sends and re-sends can't disagree.
 */
export async function notifyLoanEvent(
  ctx: MutationCtx,
  loanId: Id<"loans">,
  event: LoanEvent,
) {
  await ctx.scheduler.runAfter(0, internal.automation.sendLoanEvent, {
    loanId,
    event,
    attempt: 1,
  });
}

/** Pending, or approved but not started yet: the borrower can still withdraw. */
export function isCancellable(loan: Doc<"loans">, today: string): boolean {
  return loan.status === "pending" || isUpcoming(loan, today);
}

/**
 * Approved but not started: the tool hasn't changed hands, so either side
 * can still call it off (the lender with loans.withdraw).
 */
export function isUpcoming(loan: Doc<"loans">, today: string): boolean {
  return loan.status === "approved" && loan.startDate > today;
}

type Closing = {
  status: "declined" | "cancelled";
  closedReason?: ClosedReason;
  type: ActivityType;
  /** Who closed it: one side of the loan, or LendLoop itself. */
  by: LoanSide | "system";
  /** Which activity key it uses (see activityKey). */
  key: "loanDecided" | "loanClosed";
};

/**
 * Every way an open loan is closed (other than being returned), with what
 * the activity log records for it. loans.ts, tools.remove and the admin
 * backfill all go through this table, so a live close and a rebuilt one
 * always write the same entry.
 */
export const CLOSINGS = {
  cancelled: {
    status: "cancelled",
    type: "loan_cancelled",
    by: "borrower",
    key: "loanClosed",
  },
  declined: {
    status: "declined",
    type: "loan_declined",
    by: "lender",
    key: "loanDecided",
  },
  dates_taken: {
    status: "declined",
    closedReason: "dates_taken",
    type: "loan_auto_declined",
    by: "system",
    key: "loanDecided",
  },
  expired: {
    status: "cancelled",
    closedReason: "expired",
    type: "loan_expired",
    by: "system",
    key: "loanDecided",
  },
  withdrawn: {
    status: "cancelled",
    closedReason: "withdrawn",
    type: "loan_withdrawn",
    by: "lender",
    key: "loanClosed",
  },
  listing_removed: {
    status: "cancelled",
    closedReason: "listing_removed",
    type: "loan_listing_removed",
    by: "system",
    key: "loanClosed",
  },
} as const satisfies Record<string, Closing>;
export type ClosingName = keyof typeof CLOSINGS;

/** The closing a closed loan went through, from its status and reason. */
export function closingOf(loan: Doc<"loans">): ClosingName | undefined {
  return (Object.keys(CLOSINGS) as ClosingName[]).find((name) => {
    const c: Closing = CLOSINGS[name];
    return c.status === loan.status && c.closedReason === loan.closedReason;
  });
}

/** The activity log entry for closing `loan` the way `name` describes. */
export function closingEntry(
  loan: Doc<"loans">,
  name: ClosingName,
  at: number,
): ActivityEntry {
  const c: Closing = CLOSINGS[name];
  return {
    type: c.type,
    actor: c.by === "system" ? "system" : "user",
    actorId:
      c.by === "lender"
        ? loan.ownerId
        : c.by === "borrower"
          ? loan.borrowerId
          : undefined,
    loanId: loan._id,
    toolId: loan.toolId,
    at,
    key: activityKey[c.key](loan._id),
  };
}

/**
 * Closes an open loan: sets its status (and reason, when LendLoop closed
 * it) and logs it. The caller decides who is emailed (notifyLoanEvent).
 */
export async function closeLoan(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  name: ClosingName,
  now: number,
) {
  const c: Closing = CLOSINGS[name];
  await ctx.db.patch("loans", loan._id, {
    status: c.status,
    decidedAt: now,
    closedReason: c.closedReason,
  });
  await logActivity(ctx, closingEntry(loan, name, now));
}

/**
 * One tab of a member's loans, newest first: Incoming requests (`lender`)
 * or My requests (`borrower`). Callers paginate it, or `take` it to count.
 *
 * The filters only skip a few rows: waiting skips pending requests that
 * expired since the daily loans.expire job last ran, and history skips the
 * member's open loans (live requests and approved loans), a handful next
 * to everything closed.
 */
export function sectionQuery(
  ctx: QueryCtx,
  side: LoanSide,
  userId: Id<"users">,
  section: LoanSection,
  today: string,
) {
  const loans = ctx.db.query("loans");
  if (section === "history") {
    const all =
      side === "lender"
        ? loans.withIndex("by_owner", (q) => q.eq("ownerId", userId))
        : loans.withIndex("by_borrower", (q) => q.eq("borrowerId", userId));
    return (
      all
        .order("desc")
        // Closed is several statuses plus expired requests: no index range
        // covers it, and the rows skipped are few (see above).
        // eslint-disable-next-line @convex-dev/no-filter-in-query
        .filter((q) =>
          q.and(
            q.neq(q.field("status"), "approved"),
            q.or(
              q.neq(q.field("status"), "pending"),
              q.lt(q.field("startDate"), today),
            ),
          ),
        )
    );
  }
  const status = section === "waiting" ? "pending" : "approved";
  const newest = (
    side === "lender"
      ? loans.withIndex("by_owner_status", (q) =>
          q.eq("ownerId", userId).eq("status", status),
        )
      : loans.withIndex("by_borrower_status", (q) =>
          q.eq("borrowerId", userId).eq("status", status),
        )
  ).order("desc");
  return section === "waiting"
    ? // Not expired (isExpiredRequest); the index is ordered by creation
      // time, not start date, so this can't be a range.
      // eslint-disable-next-line @convex-dev/no-filter-in-query
      newest.filter((q) => q.gte(q.field("startDate"), today))
    : newest;
}

/** Who a loan event emails: the side of the loan it is addressed to. */
export function notificationRecipient(
  loan: Doc<"loans">,
  event: LoanEvent,
): LoanSide {
  switch (event) {
    case "loan.requested":
    case "loan.expired_owner":
      return "lender";
    case "loan.cancelled":
      // The borrower withdrew -> tell the lender; listing removed -> borrower.
      return loan.closedReason === "listing_removed" ? "borrower" : "lender";
    default:
      return "borrower";
  }
}

/** Who a loan's automation row emailed: a loan event or a reminder. */
export function activityRecipient(
  loan: Doc<"loans">,
  what: { event?: LoanEvent; reminder?: ReminderType },
): LoanSide | undefined {
  if (what.event) return notificationRecipient(loan, what.event);
  if (what.reminder) return REMINDER_RECIPIENT[what.reminder];
  return undefined;
}

/** The other side of a loan. */
export function otherSide(side: LoanSide): LoanSide {
  return side === "lender" ? "borrower" : "lender";
}

/** The member on one side of a loan. */
export function memberOn(loan: Doc<"loans">, side: LoanSide): Id<"users"> {
  return side === "lender" ? loan.ownerId : loan.borrowerId;
}
