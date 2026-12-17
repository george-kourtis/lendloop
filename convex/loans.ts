import { v } from "convex/values";
import { paginationOptsValidator, type PaginationOptions } from "convex/server";
import {
  internalMutation,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { getViewer, requireViewer } from "./lib/auth";
import { fail } from "./lib/errors";
import { assertCan, can } from "./lib/permissions";
import { addDays, todayUtc, validateLoanDates } from "./lib/dates";
import {
  closeLoan,
  findMyPendingRequest,
  findOverlappingApprovedLoan,
  isCancellable,
  isExpiredRequest,
  isUpcoming,
  notifyLoanEvent,
  overlappingPendingLoans,
  sectionQuery,
} from "./lib/loans";
import { toLoanView } from "./lib/loanView";
import { boundedPage } from "./lib/pagination";
import { getActiveTool } from "./lib/tools";
import { checkToday, memberToday, memberTodayArg, todayArg } from "./lib/today";
import { bumpCounter } from "./lib/counters";
import { activityKey, logActivity } from "./lib/activity";
import { notifyKey } from "./lib/keys";
import { findEvent } from "./lib/automationEvents";
import {
  EXPIRY_EMAIL_WINDOW_DAYS,
  MAX_BATCH_RESULTS,
  MAX_LIST_RESULTS,
  QUIET_CANCEL_MS,
  loanSectionValidator,
  loanSideValidator,
  type LoanSection,
  type LoanSide,
  type LoanStatus,
} from "./lib/constants";
import {
  fullWithinHour,
  requestEmailsPerLenderHour,
  requestsPerHour,
} from "./lib/limits";

// --- mutations ---------------------------------------------------------------

/** Loan actions take the member's own date (lib/today.ts memberToday). */
const loanAction = { loanId: v.id("loans"), today: memberTodayArg };

export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    today: memberTodayArg,
  },
  handler: async (ctx, { toolId, startDate, endDate, ...args }) => {
    const viewer = await requireViewer(ctx);
    const tool = await getActiveTool(ctx, toolId);
    assertCan(viewer, { action: "loan.request", tool });

    const today = memberToday(args.today);
    const dateError = validateLoanDates(startDate, endDate, today);
    if (dateError) fail("INVALID", dateError);

    // Each request emails the lender, so cap how fast one person can send
    // them (request -> cancel -> request would otherwise be unlimited).
    // N is at most HOURLY_LIMIT_CEILING (lib/limits.ts).
    const perHour = requestsPerHour();
    const recent = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", viewer._id))
      .order("desc")
      .take(perHour);
    if (fullWithinHour(recent, perHour)) {
      fail(
        "RATE_LIMITED",
        "You've sent a lot of requests in the last hour. Please try again later.",
      );
    }

    const clash = await findOverlappingApprovedLoan(
      ctx,
      toolId,
      { startDate, endDate },
      today,
    );
    if (clash) {
      fail(
        "CONFLICT",
        clash.endDate < today
          ? "The tool is still out on an overdue loan. Pick dates from tomorrow."
          : "The tool is already booked for some of those dates.",
      );
    }
    if (await findMyPendingRequest(ctx, toolId, viewer._id, today)) {
      fail("CONFLICT", "You already have a pending request for this tool.");
    }

    // And how many request emails one lender gets, whoever sends them.
    // Also at most HOURLY_LIMIT_CEILING.
    const perLender = requestEmailsPerLenderHour();
    const lenderRecent = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", tool.ownerId))
      .order("desc")
      .take(perLender);
    const emailLender = !fullWithinHour(lenderRecent, perLender);

    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: viewer._id,
      startDate,
      endDate,
      status: "pending",
    });
    await bumpCounter(ctx, "loans", 1);
    await logActivity(ctx, {
      type: "loan_requested",
      actor: "user",
      actorId: viewer._id,
      loanId,
      toolId,
      at: Date.now(),
      key: activityKey.loanRequested(loanId),
    });
    if (emailLender) {
      await notifyLoanEvent(ctx, loanId, "loan.requested");
    } else {
      console.warn(
        `Lender ${tool.ownerId} got ${perLender} requests within an hour; not emailing about ${loanId}`,
      );
    }
    return loanId;
  },
});

/**
 * The borrower withdraws: a pending request, or an approved loan that hasn't
 * started yet (plans change). Once the tool is with them, only the lender
 * can close the loan, by marking it returned.
 */
export const cancel = mutation({
  args: loanAction,
  handler: async (ctx, { loanId, today }) => {
    const viewer = await requireViewer(ctx);
    const loan = await getLoan(ctx, loanId);
    assertCan(viewer, { action: "loan.cancel", loan });
    if (!isCancellable(loan, memberToday(today))) {
      fail(
        "CONFLICT",
        loan.status === "approved"
          ? "This loan has already started. The lender marks it returned when the tool is back."
          : `This request is ${loan.status}, so it can't be cancelled.`,
      );
    }
    const now = Date.now();
    const tellLender = await lenderNeedsCancelEmail(ctx, loan, now);
    await closeLoan(ctx, loan, "cancelled", now);
    if (tellLender) await notifyLoanEvent(ctx, loanId, "loan.cancelled");
  },
});

/**
 * The lender calls off an approved loan before it starts (the tool broke,
 * plans changed). The borrower is emailed. Once the loan has started the
 * tool is with the borrower, so it can only end by being returned.
 */
export const withdraw = mutation({
  args: loanAction,
  handler: async (ctx, { loanId, today }) => {
    const viewer = await requireViewer(ctx);
    const loan = await getLoan(ctx, loanId);
    assertCan(viewer, { action: "loan.withdraw", loan });
    assertStatus(loan, "approved");
    if (!isUpcoming(loan, memberToday(today))) {
      fail(
        "CONFLICT",
        "This loan has already started. Mark it returned when the tool is back.",
      );
    }
    await closeLoan(ctx, loan, "withdrawn", Date.now());
    await notifyLoanEvent(ctx, loanId, "loan.withdrawn");
  },
});

/**
 * Convex mutations run as serializable transactions, so two approvals for
 * overlapping dates can't both pass the overlap check: one of them is retried
 * after the other commits and then sees the conflict.
 */
export const approve = mutation({
  args: loanAction,
  handler: async (ctx, args) => {
    const { loanId } = args;
    const viewer = await requireViewer(ctx);
    const loan = await getLoan(ctx, loanId);
    assertCan(viewer, { action: "loan.decide", loan });
    assertStatus(loan, "pending");
    await getActiveTool(ctx, loan.toolId);

    const today = memberToday(args.today);
    if (isExpiredRequest(loan, today)) {
      fail(
        "INVALID",
        "This request's start date has already passed. Decline it instead.",
      );
    }
    const clash = await findOverlappingApprovedLoan(
      ctx,
      loan.toolId,
      loan,
      today,
      loanId,
    );
    if (clash) {
      fail(
        "CONFLICT",
        clash.endDate < today
          ? "The tool is still out on an overdue loan. Mark it returned first."
          : "These dates overlap a loan you already approved.",
      );
    }

    const now = Date.now();
    await ctx.db.patch("loans", loanId, { status: "approved", decidedAt: now });
    await logActivity(ctx, {
      type: "loan_approved",
      actor: "user",
      actorId: viewer._id,
      loanId,
      toolId: loan.toolId,
      at: now,
      key: activityKey.loanDecided(loanId),
    });
    await notifyLoanEvent(ctx, loanId, "loan.approved");

    // Other pending requests for the same dates can no longer be approved.
    for (const other of await overlappingPendingLoans(ctx, loan, today)) {
      await closeLoan(ctx, other, "dates_taken", now);
      await notifyLoanEvent(ctx, other._id, "loan.declined");
    }
  },
});

/** Any pending request can be declined, so the date isn't checked. */
export const decline = mutation({
  args: loanAction,
  handler: async (ctx, { loanId }) => {
    const viewer = await requireViewer(ctx);
    const loan = await getLoan(ctx, loanId);
    assertCan(viewer, { action: "loan.decide", loan });
    assertStatus(loan, "pending");
    await closeLoan(ctx, loan, "declined", Date.now());
    await notifyLoanEvent(ctx, loanId, "loan.declined");
  },
});

/**
 * The lender confirms the tool is back (they are the one who knows). An
 * admin can close it for them, e.g. when the lender is unreachable.
 */
export const markReturned = mutation({
  args: loanAction,
  handler: async (ctx, { loanId, today }) => {
    const viewer = await requireViewer(ctx);
    const loan = await getLoan(ctx, loanId);
    assertCan(viewer, { action: "loan.markReturned", loan });
    assertStatus(loan, "approved");
    if (loan.startDate > memberToday(today)) {
      // Only the lender can cancel an upcoming loan; an admin can't.
      fail(
        "INVALID",
        can(viewer, { action: "loan.withdraw", loan })
          ? "This loan hasn't started yet. Cancel it instead if plans changed."
          : "This loan hasn't started yet, so it can't be marked returned.",
      );
    }
    const now = Date.now();
    await ctx.db.patch("loans", loanId, {
      status: "returned",
      returnedAt: now,
      returnedBy: viewer._id,
    });
    // An admin returning their own loan is just a lender doing it.
    const byAdmin = viewer._id !== loan.ownerId;
    await logActivity(ctx, {
      type: "loan_returned",
      actor: byAdmin ? "admin" : "user",
      actorId: viewer._id,
      subjectId: byAdmin ? loan.ownerId : undefined,
      loanId,
      toolId: loan.toolId,
      at: now,
      key: activityKey.loanClosed(loanId),
    });
    await notifyLoanEvent(ctx, loanId, "loan.returned");
  },
});

/**
 * Runs daily (convex/crons.ts), at 12:07 UTC: by then the start date has
 * passed in every timezone, so no member still sees the request as live.
 * Closes pending requests whose start date passed without an answer: cancelled, with closedReason "expired", and
 * both people get an email. Requests that expired more than
 * EXPIRY_EMAIL_WINDOW_DAYS ago (e.g. while this job wasn't running) are
 * closed quietly. Works in batches and re-schedules itself until done.
 */
export const expire = internalMutation({
  args: {},
  handler: async (ctx) => {
    const today = todayUtc();
    const emailFrom = addDays(today, -EXPIRY_EMAIL_WINDOW_DAYS);
    const expired = await ctx.db
      .query("loans")
      .withIndex("by_status_startDate", (q) =>
        q.eq("status", "pending").lt("startDate", today),
      )
      .take(MAX_BATCH_RESULTS);
    const now = Date.now();
    for (const loan of expired) {
      await closeLoan(ctx, loan, "expired", now);
      if (loan.startDate >= emailFrom) {
        await notifyLoanEvent(ctx, loan._id, "loan.expired");
        await notifyLoanEvent(ctx, loan._id, "loan.expired_owner");
      }
    }
    if (expired.length === MAX_BATCH_RESULTS) {
      await ctx.scheduler.runAfter(0, internal.loans.expire, {});
    }
    return { expired: expired.length };
  },
});

// --- queries -----------------------------------------------------------------

/**
 * Pending requests for my tools that I can still act on, for the nav badge.
 * Safe to call before the user's profile exists (returns 0).
 */
export const pendingIncomingCount = query({
  args: { today: todayArg },
  handler: async (ctx, args) => {
    const today = checkToday(args.today);
    const viewer = await getViewer(ctx);
    if (!viewer) return 0;
    const waiting = await sectionQuery(
      ctx,
      "lender",
      viewer._id,
      "waiting",
      today,
    ).take(MAX_LIST_RESULTS);
    return waiting.length;
  },
});

const sectionArgs = {
  paginationOpts: paginationOptsValidator,
  section: loanSectionValidator,
  today: todayArg,
};

/** "My requests": one tab of the loans where I am the borrower. */
export const myRequests = query({
  args: sectionArgs,
  handler: (ctx, args) => sectionPage(ctx, "borrower", args),
});

/** "Incoming requests": one tab of the loans of tools I own. */
export const incoming = query({
  args: sectionArgs,
  handler: (ctx, args) => sectionPage(ctx, "lender", args),
});

/**
 * The counts on the Incoming / My requests tabs, each capped (`more` means
 * "at least MAX_LIST_RESULTS"). History has no count, only whether it has
 * anything: with "All" it decides which groups to show, and none at all
 * means the page's empty state.
 */
export const sectionCounts = query({
  args: { side: loanSideValidator, today: todayArg },
  handler: async (ctx, args) => {
    const today = checkToday(args.today);
    const viewer = await requireViewer(ctx);
    const count = async (section: "waiting" | "active") => {
      const rows = await sectionQuery(
        ctx,
        args.side,
        viewer._id,
        section,
        today,
      ).take(MAX_LIST_RESULTS + 1);
      return {
        count: Math.min(rows.length, MAX_LIST_RESULTS),
        more: rows.length > MAX_LIST_RESULTS,
      };
    };
    const [waiting, active, history] = await Promise.all([
      count("waiting"),
      count("active"),
      sectionQuery(ctx, args.side, viewer._id, "history", today).first(),
    ]);
    return { waiting, active, hasHistory: history !== null };
  },
});

/**
 * The loan a notification email links to (`?loan=`), shown pinned above the
 * tabs so it is there whatever page of its group it is on. Null unless it
 * is in the viewer's own list on that side, so a crafted link (any string,
 * someone else's loan) reveals nothing, not even that the loan exists.
 */
export const linked = query({
  args: { loanId: v.string(), side: loanSideValidator, today: todayArg },
  handler: async (ctx, args) => {
    const today = checkToday(args.today);
    const viewer = await requireViewer(ctx);
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    const loan = loanId ? await ctx.db.get("loans", loanId) : null;
    if (!loan || !can(viewer, { action: "loan.view", loan, as: args.side })) {
      return null;
    }
    return toLoanView(ctx, loan, today, args.side);
  },
});

// --- helpers -----------------------------------------------------------------

/**
 * One page of a member's loans in one tab. Only their own: the index is
 * keyed by the viewer, so there is nobody else's loan to check access to.
 */
async function sectionPage(
  ctx: QueryCtx,
  side: LoanSide,
  args: {
    paginationOpts: PaginationOptions;
    section: LoanSection;
    today: string;
  },
) {
  const today = checkToday(args.today);
  const viewer = await requireViewer(ctx);
  const result = await sectionQuery(
    ctx,
    side,
    viewer._id,
    args.section,
    today,
  ).paginate(boundedPage(args.paginationOpts));
  return {
    ...result,
    page: await Promise.all(
      result.page.map((l) => toLoanView(ctx, l, today, side)),
    ),
  };
}

async function getLoan(ctx: QueryCtx, loanId: Id<"loans">) {
  const loan = await ctx.db.get("loans", loanId);
  if (!loan) fail("NOT_FOUND", "Request not found.");
  return loan;
}

function assertStatus(loan: Doc<"loans">, expected: LoanStatus) {
  if (loan.status !== expected) {
    const noun = loan.status === "pending" ? "request" : "loan";
    fail(
      "CONFLICT",
      `This ${noun} is ${loan.status}, so that action is no longer possible.`,
    );
  }
}

/**
 * Whether the lender is emailed when the borrower cancels. Always for an
 * approved loan. For a pending request, only if the lender was emailed
 * about it (sent, or on its way) and it wasn't withdrawn within
 * QUIET_CANCEL_MS: request -> cancel -> request then can't flood their inbox.
 */
async function lenderNeedsCancelEmail(
  ctx: QueryCtx,
  loan: Doc<"loans">,
  now: number,
): Promise<boolean> {
  if (loan.status !== "pending") return true;
  if (now - loan._creationTime < QUIET_CANCEL_MS) return false;
  const requestEmail = await findEvent(
    ctx,
    notifyKey(loan._id, "loan.requested"),
  );
  return requestEmail?.status === "sent" || requestEmail?.status === "queued";
}
