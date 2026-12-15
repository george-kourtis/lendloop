import { v } from "convex/values";
import {
  paginationOptsValidator,
  type FilterBuilder,
  type NamedTableInfo,
  type PaginationResult,
} from "convex/server";
import { internalMutation, query, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { DataModel, Doc } from "./_generated/dataModel";
import { requireViewer } from "./lib/auth";
import { assertCan, type AdminAction } from "./lib/permissions";
import { boundedPage } from "./lib/pagination";
import { readCounters, setCounter } from "./lib/counters";
import { logAutomation } from "./lib/activity";
import { checkToday, todayArg } from "./lib/today";
import { getAvailability } from "./lib/loans";
import { toLoanView } from "./lib/loanView";
import {
  backfillLoan,
  backfillTool,
  backfillUser,
  emptyTally,
  tally,
  type Tally,
} from "./lib/backfill";
import {
  activityCategoryValidator,
  activitySortValidator,
  listingSortValidator,
  listingStatusValidator,
  loanSortValidator,
  loanStatusValidator,
  memberSortValidator,
  type CounterName,
  type ListingStatus,
} from "./lib/constants";

/**
 * Admin back office. Every query checks the caller is an admin (the pages
 * check too, but only this check counts). Lists are paginated; "search"
 * takes either free text or an exact document ID pasted from elsewhere.
 */

async function requireAdmin(ctx: QueryCtx, action: AdminAction) {
  const viewer = await requireViewer(ctx);
  assertCan(viewer, { action });
  return viewer;
}

/** A finished one-page result, for exact-ID matches. */
function onePage<T>(items: T[]): PaginationResult<T> {
  return { page: items, isDone: true, continueCursor: "" };
}

async function mapPage<T, U>(
  result: PaginationResult<T>,
  fn: (item: T) => Promise<U> | U,
): Promise<PaginationResult<U>> {
  return { ...result, page: await Promise.all(result.page.map(fn)) };
}

const cleanSearch = (s: string | undefined) => s?.trim() ?? "";

// --- overview ----------------------------------------------------------------

/** Totals for the admin home and the count at the top of each page. */
export const counts = query({
  args: {},
  handler: async (ctx): Promise<Record<CounterName, number>> => {
    await requireAdmin(ctx, "user.viewAll");
    return readCounters(ctx);
  },
});

// --- members -----------------------------------------------------------------

export const members = query({
  args: {
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    sort: v.optional(memberSortValidator),
    trustedOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "user.viewAll");
    const search = cleanSearch(args.search);
    const opts = boundedPage(args.paginationOpts);
    const trusted = args.trustedOnly === true;

    if (search) {
      const id = ctx.db.normalizeId("users", search);
      if (id) {
        const user = await ctx.db.get("users", id);
        return onePage(
          user && (!trusted || user.isTrustedLender) ? [toMember(user)] : [],
        );
      }
      // Best match first: search can't be combined with another ordering.
      const result = await ctx.db
        .query("users")
        .withSearchIndex("search_text", (q) => {
          const base = q.search("searchText", search);
          return trusted ? base.eq("isTrustedLender", true) : base;
        })
        .paginate(opts);
      return mapPage(result, toMember);
    }

    const sort = args.sort ?? "newest";
    const base =
      sort === "name"
        ? trusted
          ? ctx.db
              .query("users")
              .withIndex("by_trusted_name", (q) =>
                q.eq("isTrustedLender", true),
              )
          : ctx.db.query("users").withIndex("by_name")
        : trusted
          ? ctx.db
              .query("users")
              .withIndex("by_trusted", (q) => q.eq("isTrustedLender", true))
          : ctx.db.query("users");
    const result = await base
      .order(sort === "newest" ? "desc" : "asc")
      .paginate(opts);
    return mapPage(result, toMember);
  },
});

function toMember(u: Doc<"users">) {
  return {
    _id: u._id,
    name: u.name,
    email: u.email,
    isTrustedLender: u.isTrustedLender,
    joinedAt: u._creationTime,
  };
}

// --- listings ----------------------------------------------------------------

export const listings = query({
  args: {
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    sort: v.optional(listingSortValidator),
    status: v.optional(listingStatusValidator),
    today: todayArg,
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "tool.viewAll");
    const today = checkToday(args.today);
    const search = cleanSearch(args.search);
    const opts = boundedPage(args.paginationOpts);
    const status = args.status ?? "active";

    if (search) {
      // An exact listing ID shows that listing whatever the status filter
      // says: the admin asked for that one.
      const toolId = ctx.db.normalizeId("tools", search);
      if (toolId) {
        const tool = await ctx.db.get("tools", toolId);
        return onePage(tool ? [await toListing(ctx, tool, today)] : []);
      }
      // A member ID lists that member's listings.
      const ownerId = ctx.db.normalizeId("users", search);
      if (ownerId) {
        const byOwner = ctx.db.query("tools");
        const result = await (
          status === "all"
            ? byOwner.withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
            : byOwner.withIndex("by_owner_removedAt", (q) =>
                status === "active"
                  ? q.eq("ownerId", ownerId).eq("removedAt", undefined)
                  : q.eq("ownerId", ownerId).gte("removedAt", 0),
              )
        )
          .order("desc")
          .paginate(opts);
        return mapPage(result, (t) => toListing(ctx, t, today));
      }
      const result = await ctx.db
        .query("tools")
        .withSearchIndex("search_name", (q) => q.search("name", search))
        // A search index can only filter on equality, not "removedAt is
        // set"; search results are already narrowed to matching names.
        // eslint-disable-next-line @convex-dev/no-filter-in-query
        .filter((q) => statusFilter(q, status))
        .paginate(opts);
      return mapPage(result, (t) => toListing(ctx, t, today));
    }

    const sort = args.sort ?? "newest";
    const order = sort === "newest" ? "desc" : "asc";
    let result: PaginationResult<Doc<"tools">>;
    if (status === "active") {
      result = await (
        sort === "name"
          ? ctx.db
              .query("tools")
              .withIndex("by_removedAt_name", (q) =>
                q.eq("removedAt", undefined),
              )
          : ctx.db
              .query("tools")
              .withIndex("by_removedAt", (q) => q.eq("removedAt", undefined))
      )
        .order(order)
        .paginate(opts);
    } else if (status === "removed" && sort !== "name") {
      // Removed listings sort by when they were removed.
      result = await ctx.db
        .query("tools")
        .withIndex("by_removedAt", (q) => q.gte("removedAt", 0))
        .order(order)
        .paginate(opts);
    } else if (status === "all") {
      result = await (
        sort === "name"
          ? ctx.db.query("tools").withIndex("by_name")
          : ctx.db.query("tools")
      )
        .order(order)
        .paginate(opts);
    } else {
      // Removed listings by name: no index has both. Removed listings are
      // few and this is an admin-only view, so filtering the name index is
      // fine.
      result = await ctx.db
        .query("tools")
        .withIndex("by_name")
        .order(order)
        // eslint-disable-next-line @convex-dev/no-filter-in-query
        .filter((q) => q.neq(q.field("removedAt"), undefined))
        .paginate(opts);
    }
    return mapPage(result, (t) => toListing(ctx, t, today));
  },
});

function statusFilter(
  q: FilterBuilder<NamedTableInfo<DataModel, "tools">>,
  status: ListingStatus,
) {
  if (status === "active") return q.eq(q.field("removedAt"), undefined);
  if (status === "removed") return q.neq(q.field("removedAt"), undefined);
  return true;
}

async function toListing(ctx: QueryCtx, t: Doc<"tools">, today: string) {
  const removed = t.removedAt !== undefined;
  const [owner, remover, availability] = await Promise.all([
    ctx.db.get("users", t.ownerId),
    t.removedBy ? ctx.db.get("users", t.removedBy) : null,
    removed ? null : getAvailability(ctx, t._id, today),
  ]);
  return {
    _id: t._id,
    name: t.name,
    category: t.category,
    condition: t.condition,
    createdAt: t._creationTime,
    owner: { _id: t.ownerId, name: owner?.name ?? "Unknown" },
    onLoan: availability?.status === "on_loan",
    removedAt: t.removedAt,
    removedBy: remover
      ? {
          name: remover.name,
          // Removed by someone other than the owner: an admin.
          isAdmin: remover._id !== t.ownerId,
        }
      : undefined,
  };
}

// --- loans -------------------------------------------------------------------

export const loans = query({
  args: {
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    sort: v.optional(loanSortValidator),
    status: v.optional(loanStatusValidator),
    today: todayArg,
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "loan.viewAll");
    const today = checkToday(args.today);
    const search = cleanSearch(args.search);
    const opts = boundedPage(args.paginationOpts);
    const status = args.status;
    const sort = args.sort ?? "newest";
    const order = sort === "newest" || sort === "start_desc" ? "desc" : "asc";
    const view = (l: Doc<"loans">) => toAdminLoan(ctx, l, today);

    if (search) {
      const loanId = ctx.db.normalizeId("loans", search);
      if (loanId) {
        const loan = await ctx.db.get("loans", loanId);
        return onePage(loan ? [await view(loan)] : []);
      }
      // A listing ID shows every loan of that listing.
      const toolId = ctx.db.normalizeId("tools", search);
      if (toolId) {
        const result = await ctx.db
          .query("loans")
          .withIndex("by_tool_status", (q) =>
            status
              ? q.eq("toolId", toolId).eq("status", status)
              : q.eq("toolId", toolId),
          )
          .order(order)
          .paginate(opts);
        return mapPage(result, view);
      }
      // Anything else matches nothing: loans are found by ID.
      return onePage([]);
    }

    const byStart = sort === "start_desc" || sort === "start_asc";
    const base = status
      ? byStart
        ? ctx.db
            .query("loans")
            .withIndex("by_status_startDate", (q) => q.eq("status", status))
        : ctx.db
            .query("loans")
            .withIndex("by_status", (q) => q.eq("status", status))
      : byStart
        ? ctx.db.query("loans").withIndex("by_startDate")
        : ctx.db.query("loans");
    return mapPage(await base.order(order).paginate(opts), view);
  },
});

async function toAdminLoan(ctx: QueryCtx, loan: Doc<"loans">, today: string) {
  return {
    ...(await toLoanView(ctx, loan, today, "admin")),
    toolId: loan.toolId,
    requestedAt: loan._creationTime,
  };
}

// --- activity ----------------------------------------------------------------

export const activity = query({
  args: {
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    sort: v.optional(activitySortValidator),
    category: v.optional(activityCategoryValidator),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "activity.view");
    const search = cleanSearch(args.search);
    const opts = boundedPage(args.paginationOpts);
    const order = args.sort === "oldest" ? "asc" : "desc";
    const category = args.category;
    const view = (e: Doc<"activityLog">) => toActivity(ctx, e);
    const inCategory = (
      q: FilterBuilder<NamedTableInfo<DataModel, "activityLog">>,
    ) => (category ? q.eq(q.field("category"), category) : true);

    if (search) {
      // History of one loan, one listing, or what one member did.
      const loanId = ctx.db.normalizeId("loans", search);
      const toolId = ctx.db.normalizeId("tools", search);
      const userId = ctx.db.normalizeId("users", search);
      const base = loanId
        ? ctx.db
            .query("activityLog")
            .withIndex("by_loan_at", (q) => q.eq("loanId", loanId))
        : toolId
          ? ctx.db
              .query("activityLog")
              .withIndex("by_tool_at", (q) => q.eq("toolId", toolId))
          : userId
            ? ctx.db
                .query("activityLog")
                .withIndex("by_actor_at", (q) => q.eq("actorId", userId))
            : null;
      if (!base) return onePage([]);
      // One loan's, listing's or member's history is short, so filtering it
      // by category is cheap.
      const result = await base
        .order(order)
        // eslint-disable-next-line @convex-dev/no-filter-in-query
        .filter((q) => inCategory(q))
        .paginate(opts);
      return mapPage(result, view);
    }

    const base = category
      ? ctx.db
          .query("activityLog")
          .withIndex("by_category_at", (q) => q.eq("category", category))
      : ctx.db.query("activityLog").withIndex("by_at");
    return mapPage(await base.order(order).paginate(opts), view);
  },
});

async function toActivity(ctx: QueryCtx, e: Doc<"activityLog">) {
  const [actorUser, tool, loan, subject] = await Promise.all([
    e.actorId ? ctx.db.get("users", e.actorId) : null,
    e.toolId ? ctx.db.get("tools", e.toolId) : null,
    e.loanId ? ctx.db.get("loans", e.loanId) : null,
    e.subjectId ? ctx.db.get("users", e.subjectId) : null,
  ]);
  // Automation entries only carry the loan: name its tool too.
  const loanTool =
    !tool && loan ? await ctx.db.get("tools", loan.toolId) : null;
  const shownTool = tool ?? loanTool;
  return {
    _id: e._id,
    type: e.type,
    category: e.category,
    at: e.at,
    actor:
      e.actor === "system"
        ? { kind: e.actor, name: "System" }
        : e.actor === "automation"
          ? { kind: e.actor, name: "Automation" }
          : {
              kind: e.actor,
              name: actorUser?.name ?? "Unknown",
              _id: e.actorId,
            },
    tool: shownTool ? { _id: shownTool._id, name: shownTool.name } : undefined,
    loanId: e.loanId,
    subject: subject ? { _id: subject._id, name: subject.name } : undefined,
    detail: e.detail,
    failure: e.failure,
  };
}

// --- backfill ----------------------------------------------------------------

const BACKFILL_BATCH = 200;
const PHASES = ["users", "tools", "loans", "automation", "activity"] as const;
type Phase = (typeof PHASES)[number];

/**
 * One-off (and safe to re-run): builds activity history from existing data
 * and recounts every counter from scratch. Works through the tables in
 * batches and schedules itself until done. Run it with:
 *   npx convex run admin:backfill
 */
export const backfill = internalMutation({
  args: {
    phase: v.optional(v.union(...PHASES.map((p) => v.literal(p)))),
    cursor: v.optional(v.union(v.string(), v.null())),
    counts: v.optional(tally),
  },
  handler: async (ctx, args) => {
    const phase: Phase = args.phase ?? "users";
    const cursor = args.cursor ?? null;
    const counts: Tally = args.counts ?? emptyTally();
    const opts = { numItems: BACKFILL_BATCH, cursor };

    let done: boolean;
    let next: string;
    switch (phase) {
      case "users": {
        const r = await ctx.db.query("users").paginate(opts);
        for (const u of r.page) await backfillUser(ctx, u, counts);
        ({ isDone: done, continueCursor: next } = r);
        break;
      }
      case "tools": {
        const r = await ctx.db.query("tools").paginate(opts);
        for (const t of r.page) await backfillTool(ctx, t, counts);
        ({ isDone: done, continueCursor: next } = r);
        break;
      }
      case "loans": {
        const r = await ctx.db.query("loans").paginate(opts);
        for (const l of r.page) await backfillLoan(ctx, l, counts);
        ({ isDone: done, continueCursor: next } = r);
        break;
      }
      case "automation": {
        const r = await ctx.db.query("automationEvents").paginate(opts);
        for (const e of r.page) await logAutomation(ctx, e);
        ({ isDone: done, continueCursor: next } = r);
        break;
      }
      case "activity": {
        // Counted last, after every entry above has been written.
        const r = await ctx.db.query("activityLog").paginate(opts);
        counts.activity += r.page.length;
        ({ isDone: done, continueCursor: next } = r);
        break;
      }
    }

    if (!done) {
      await ctx.scheduler.runAfter(0, internal.admin.backfill, {
        phase,
        cursor: next,
        counts,
      });
      return { phase, done: false };
    }
    const nextPhase = PHASES[PHASES.indexOf(phase) + 1];
    if (nextPhase) {
      await ctx.scheduler.runAfter(0, internal.admin.backfill, {
        phase: nextPhase,
        cursor: null,
        counts,
      });
      return { phase, done: false };
    }
    for (const [name, value] of Object.entries(counts)) {
      await setCounter(ctx, name as CounterName, value);
    }
    return { phase, done: true, counts };
  },
});
