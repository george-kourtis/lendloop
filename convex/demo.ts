import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { addDays, todayUtc } from "./lib/dates";
import { fail } from "./lib/errors";
import { notifyLoanEvent } from "./lib/loans";
import {
  MAX_BATCH_RESULTS,
  type LoanStatus,
  type ToolCategory,
  type ToolCondition,
} from "./lib/constants";

const DEMO_TOKEN_PREFIX = "https://placeholder.clerk.accounts.dev|demo-";

async function demoUser(
  ctx: MutationCtx,
  key: string,
  name: string,
  isTrustedLender = false,
) {
  const tokenIdentifier = `${DEMO_TOKEN_PREFIX}${key}`;
  const existing = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenIdentifier))
    .unique();
  if (existing) return existing._id;
  return ctx.db.insert("users", {
    tokenIdentifier,
    name,
    email: `${key}@example.com`,
    isTrustedLender,
  });
}

async function demoTool(
  ctx: MutationCtx,
  ownerId: Id<"users">,
  name: string,
  category: ToolCategory,
  condition: ToolCondition,
  description: string,
) {
  const mine = await ctx.db
    .query("tools")
    .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
    .take(MAX_BATCH_RESULTS);
  const existing = mine.find(
    (t) => t.name === name && t.removedAt === undefined,
  );
  if (existing) return existing._id;
  return ctx.db.insert("tools", {
    ownerId,
    name,
    category,
    condition,
    description,
  });
}

/**
 * Demo helper: fills the board for one signed-in user, so every screen has
 * something to act on without needing several real accounts.
 *
 * Creates three neighbours (Carol, Dan, Eve), tools for them and for you, and
 * loans in every state: requests waiting on you (two overlap, so approving one
 * auto-declines the other), a loan to mark returned, an overdue loan, and on
 * your side an approved future loan you can cancel and a pending request.
 * Requests to you and approvals for you go through n8n, so emails land in
 * Mailpit and the cards show automation activity.
 *
 * Neighbours and tools are reused on re-runs; loans are added each time, so
 * run it once (or after `docker compose down -v`).
 *
 *   npx convex run demo:seed '{"email":"you@example.com"}'
 */
export const seed = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    const me = (await ctx.db.query("users").take(MAX_BATCH_RESULTS)).find(
      (u) => u.email.toLowerCase() === email.toLowerCase(),
    );
    if (!me) fail("NOT_FOUND", "No user with that email. Sign in once first.");

    const carol = await demoUser(ctx, "carol", "Carol", true);
    const dan = await demoUser(ctx, "dan", "Dan");
    const eve = await demoUser(ctx, "eve", "Eve");

    // Your listings (you are the lender).
    const drill = await demoTool(
      ctx,
      me._id,
      "Cordless drill",
      "power_tools",
      "good",
      "18V, two batteries and a bit set.",
    );
    const washer = await demoTool(
      ctx,
      me._id,
      "Pressure washer",
      "cleaning",
      "fair",
      "Good for patios and bikes. Hose included.",
    );
    const tent = await demoTool(
      ctx,
      me._id,
      "Four-person tent",
      "camping",
      "good",
      "Pitches in ten minutes. Pegs and mallet in the bag.",
    );

    // Neighbours' listings (you are the borrower, or can request them).
    const saw = await demoTool(
      ctx,
      carol,
      "Circular saw",
      "power_tools",
      "good",
      "185mm blade, guide rail included.",
    );
    const mower = await demoTool(
      ctx,
      dan,
      "Lawn mower",
      "garden",
      "worn",
      "Petrol. Pulls a bit to the left.",
    );
    const mixer = await demoTool(
      ctx,
      eve,
      "Stand mixer",
      "kitchen",
      "new",
      "Bowl, whisk, dough hook.",
    );
    const sander = await demoTool(
      ctx,
      carol,
      "Belt sander",
      "power_tools",
      "fair",
      "",
    );
    await demoTool(
      ctx,
      dan,
      "Tile cutter",
      "hand_tools",
      "good",
      "Cuts up to 60cm tiles.",
    );
    await demoTool(
      ctx,
      eve,
      "Kayak",
      "camping",
      "good",
      "Single seat, paddle and life vest included.",
    );

    const today = todayUtc();
    const d = (n: number) => addDays(today, n);
    const now = Date.now();
    const loan = async (
      toolId: Id<"tools">,
      ownerId: Id<"users">,
      borrowerId: Id<"users">,
      from: number,
      to: number,
      status: LoanStatus,
    ) =>
      ctx.db.insert("loans", {
        toolId,
        ownerId,
        borrowerId,
        startDate: d(from),
        endDate: d(to),
        status,
        ...(status !== "pending" && { decidedAt: now }),
        ...(status === "returned" && { returnedAt: now }),
      });

    // Incoming: requests waiting on you.
    const incoming = [
      await loan(drill, me._id, carol, 2, 4, "pending"),
      await loan(drill, me._id, dan, 3, 5, "pending"), // overlaps Carol's
      await loan(drill, me._id, eve, 10, 12, "pending"),
      await loan(washer, me._id, carol, 6, 8, "pending"),
    ];
    for (const loanId of incoming) {
      await notifyLoanEvent(ctx, loanId, "loan.requested");
    }
    // Incoming: loans already approved.
    await loan(washer, me._id, dan, -1, 2, "approved"); // started: mark returned
    const overdue = await loan(tent, me._id, eve, -6, -2, "approved"); // overdue
    await loan(tent, me._id, carol, 7, 9, "approved"); // not started yet

    // Your requests.
    const future = await loan(saw, carol, me._id, 5, 7, "approved"); // cancellable
    await notifyLoanEvent(ctx, future, "loan.approved");
    await loan(mower, dan, me._id, 3, 4, "pending");
    await loan(mixer, eve, me._id, 1, 2, "declined");
    await loan(sander, carol, me._id, -10, -7, "returned");

    // Rows above are inserted directly, so bring the admin counters and
    // activity log up to date (safe to re-run).
    await ctx.scheduler.runAfter(0, internal.admin.backfill, {});

    return {
      user: me.name,
      incomingRequests: incoming.length,
      overdueLoanId: overdue,
      cancellableLoanId: future,
    };
  },
});

/**
 * Demo helper: turns an approved loan into an overdue one by moving its dates
 * into the past, so the daily reminder workflow has something to do. Without
 * a loanId it picks the approved loan that ends last.
 *
 * Internal: only callable with the deployment admin key (CLI or dashboard),
 * never from the browser.
 *
 *   npx convex run demo:makeOverdue
 *   npx convex run demo:makeOverdue '{"loanId":"<id>","daysOverdue":2}'
 */
export const makeOverdue = internalMutation({
  args: {
    loanId: v.optional(v.id("loans")),
    daysOverdue: v.optional(v.number()),
  },
  handler: async (ctx, { loanId, daysOverdue = 2 }) => {
    const loan = loanId
      ? await ctx.db.get("loans", loanId)
      : await ctx.db
          .query("loans")
          .withIndex("by_status_endDate", (q) => q.eq("status", "approved"))
          .order("desc")
          .first();
    if (loan?.status !== "approved") {
      fail("INVALID", "Pick an approved loan (approve a request first).");
    }
    const endDate = addDays(todayUtc(), -daysOverdue);
    const startDate = addDays(endDate, -3);
    await ctx.db.patch("loans", loan._id, { startDate, endDate });
    return { loanId: loan._id, startDate, endDate };
  },
});

/**
 * Demo helper: moves a loan's dates relative to today, so the daily
 * reminders have something to send. Days are offsets from today: 1 is
 * tomorrow, -1 yesterday. For example, a loan that started yesterday and
 * ends tomorrow gets a "due soon" reminder; one starting tomorrow gets
 * pickup reminders.
 *
 * Internal: only callable with the deployment admin key.
 *
 *   npx convex run demo:setLoanDates '{"loanId":"<id>","startInDays":-1,"endInDays":1}'
 */
export const setLoanDates = internalMutation({
  args: {
    loanId: v.id("loans"),
    startInDays: v.number(),
    endInDays: v.number(),
  },
  handler: async (ctx, { loanId, startInDays, endInDays }) => {
    const loan = await ctx.db.get("loans", loanId);
    if (!loan) fail("NOT_FOUND", "No loan with that id.");
    if (endInDays < startInDays)
      fail("INVALID", "The end is before the start.");
    const today = todayUtc();
    const startDate = addDays(today, startInDays);
    const endDate = addDays(today, endInDays);
    await ctx.db.patch("loans", loanId, { startDate, endDate });
    return { loanId, startDate, endDate };
  },
});

/** Most filler tools one call may add (keeps the insert loop bounded). */
const MAX_FILLER_TOOLS = 100;

/**
 * Demo helper: lists `count` plain tools for the demo neighbour Dan, so the
 * tool lists have more than one page ("Load more", "Show more"). The
 * end-to-end setup runs it before demo:seed, so the seed's tools stay on top.
 *
 * Internal: only callable with the deployment admin key.
 *
 *   npx convex run demo:seedFillerTools '{"count":30}'
 */
export const seedFillerTools = internalMutation({
  args: { count: v.number() },
  handler: async (ctx, { count }) => {
    if (!Number.isInteger(count) || count < 1 || count > MAX_FILLER_TOOLS) {
      fail(
        "INVALID",
        `count must be a whole number from 1 to ${MAX_FILLER_TOOLS}.`,
      );
    }
    const dan = await demoUser(ctx, "dan", "Dan");
    for (let i = 1; i <= count; i++) {
      await demoTool(
        ctx,
        dan,
        `Filler tool ${String(i).padStart(3, "0")}`,
        "other",
        "good",
        "",
      );
    }
    // Inserted directly, like demo:seed: bring the counters and log up to date.
    await ctx.scheduler.runAfter(0, internal.admin.backfill, {});
    return { owner: dan, count };
  },
});
