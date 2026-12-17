import { v, type ObjectType } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireViewer, type ViewerWithProfile } from "./lib/auth";
import { fail } from "./lib/errors";
import { assertCan } from "./lib/permissions";
import {
  checkToday,
  memberToday,
  memberTodayArg,
  todayArg,
  publicToday,
} from "./lib/today";
import {
  closeLoan,
  findMyPendingRequest,
  getAvailability,
  hasApprovedLoan,
  isExpiredRequest,
  notifyLoanEvent,
  openLoansForTool,
} from "./lib/loans";
import { getActiveTool } from "./lib/tools";
import { hasHiddenChars, looksLikeLink, normaliseNewlines } from "./lib/text";
import { boundedPage } from "./lib/pagination";
import { bumpCounter } from "./lib/counters";
import { activityKey, logActivity } from "./lib/activity";
import {
  LIMITS,
  MAX_ACTIVE_LISTINGS,
  MAX_LIST_RESULTS,
  categoryValidator,
  conditionValidator,
  type ToolCategory,
} from "./lib/constants";
import { fullWithinHour, listingsPerHour } from "./lib/limits";

/**
 * Public (signed-out) list of tools available today, newest first, one page
 * at a time. Data minimisation: only name and category; no owner,
 * description or booking dates. Tools on loan are left out rather than
 * flagged, so visitors only see what they could borrow now.
 *
 * Availability depends on today's loans, so it can't be an index: each page
 * reads numItems active listings and drops the ones on loan. A page can
 * therefore come back short (even empty) while more remain; the client
 * keeps loading until it has enough to show (see PublicToolList).
 */
export const listPublic = query({
  args: { paginationOpts: paginationOptsValidator, today: todayArg },
  handler: async (ctx, args) => {
    // Bounded by the clock, so visitors can't ask which tools are booked
    // on other days (see publicToday for why this is safe to cache).
    // eslint-disable-next-line @convex-dev/no-time-or-random-in-queries
    const today = publicToday(args.today);
    const result = await activeTools(ctx).paginate(
      boundedPage(args.paginationOpts),
    );
    const available = await Promise.all(
      result.page.map(
        async (t) =>
          (await getAvailability(ctx, t._id, today)).status === "available",
      ),
    );
    return {
      ...result,
      page: result.page
        .filter((_, i) => available[i])
        .map((tool) => ({
          _id: tool._id,
          name: tool.name,
          category: tool.category,
        })),
    };
  },
});

/**
 * Signed-in browse view with availability, newest first, optionally filtered
 * by category, or searched by name (best match first). Paginated: details
 * (owner, availability, my pending request) are looked up for one page only.
 */
export const list = query({
  args: {
    paginationOpts: paginationOptsValidator,
    category: v.optional(categoryValidator),
    search: v.optional(v.string()),
    today: todayArg,
  },
  handler: async (ctx, args) => {
    const today = checkToday(args.today);
    const viewer = await requireViewer(ctx);
    const search = args.search?.trim().slice(0, LIMITS.search) ?? "";
    const opts = boundedPage(args.paginationOpts);
    const result = search
      ? await ctx.db
          .query("tools")
          .withSearchIndex("search_name", (q) => {
            const active = q.search("name", search).eq("removedAt", undefined);
            return args.category
              ? active.eq("category", args.category)
              : active;
          })
          .paginate(opts)
      : await activeTools(ctx, args.category).paginate(opts);
    return {
      ...result,
      page: await Promise.all(
        result.page.map((t) => withDetails(ctx, t, viewer, today)),
      ),
    };
  },
});

export const mine = query({
  args: { today: todayArg },
  handler: async (ctx, args) => {
    const today = checkToday(args.today);
    const viewer = await requireViewer(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner_removedAt", (q) =>
        q.eq("ownerId", viewer._id).eq("removedAt", undefined),
      )
      .order("desc")
      .take(MAX_LIST_RESULTS);
    return Promise.all(tools.map((t) => withDetails(ctx, t, viewer, today)));
  },
});

const toolFields = {
  name: v.string(),
  category: categoryValidator,
  condition: conditionValidator,
  description: v.string(),
};

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    assertCan(viewer, { action: "tool.create" });
    const fields = cleanToolFields(args);
    await assertCanListMore(ctx, viewer._id);
    const toolId = await ctx.db.insert("tools", {
      ...fields,
      ownerId: viewer._id,
    });
    await bumpCounter(ctx, "tools", 1);
    await bumpCounter(ctx, "toolsActive", 1);
    await logActivity(ctx, {
      type: "listing_created",
      actor: "user",
      actorId: viewer._id,
      toolId,
      at: Date.now(),
      key: activityKey.listingCreated(toolId),
    });
    return toolId;
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...fields }) => {
    const viewer = await requireViewer(ctx);
    const tool = await getActiveTool(ctx, toolId);
    assertCan(viewer, { action: "tool.update", tool });
    // Loan cards and reminder emails show the tool's current name, so a
    // borrower with an approved loan would see it change under them.
    // Pending requests don't block: nothing is agreed yet.
    if (await hasApprovedLoan(ctx, toolId)) {
      fail(
        "CONFLICT",
        "This tool has an approved loan. You can edit it once the loan is returned or cancelled.",
      );
    }
    await ctx.db.patch("tools", toolId, cleanToolFields(fields));
  },
});

/**
 * Owner or admin. Soft-deletes the listing so loan history stays readable.
 * Pending and upcoming loans are cancelled and the borrowers are notified.
 * A tool that is out on loan can't be deleted (mark it returned first),
 * unless an admin asks to `moderate` (Admin > Listings): moderation can't
 * wait for the lender. The loan in progress then stays open, with its
 * reminders, until the lender or an admin marks it returned. Moderation is
 * asked for explicitly, so an admin on their own listings page gets the
 * owner rules like everyone else.
 */
export const remove = mutation({
  args: {
    toolId: v.id("tools"),
    moderate: v.optional(v.boolean()),
    today: memberTodayArg,
  },
  handler: async (ctx, { toolId, moderate = false, ...args }) => {
    const viewer = await requireViewer(ctx);
    const tool = await getActiveTool(ctx, toolId);
    assertCan(viewer, { action: "tool.remove", tool });
    if (moderate) assertCan(viewer, { action: "tool.moderate" });

    const today = memberToday(args.today);
    const openLoans = await openLoansForTool(ctx, toolId);
    // Audit attribution follows ownership; moderation is the caller's
    // explicit, permission-checked choice above. An admin moderating their
    // own listing is still logged as its owner deleting it.
    const byAdmin = viewer._id !== tool.ownerId;

    // A loan in progress (the tool is with the borrower) stays open: its
    // reminders keep going and it is closed by marking it returned.
    const inProgress = (l: (typeof openLoans)[number]) =>
      l.status === "approved" && l.startDate <= today;
    if (!moderate && openLoans.some(inProgress)) {
      fail(
        "CONFLICT",
        "This tool is currently out on loan. Mark it returned before removing it.",
      );
    }

    const now = Date.now();
    for (const loan of openLoans) {
      if (inProgress(loan)) continue;
      await closeLoan(ctx, loan, "listing_removed", now);
      // An expired request was never going to happen; closing it is
      // housekeeping, not news worth an email.
      if (!isExpiredRequest(loan, today)) {
        await notifyLoanEvent(ctx, loan._id, "loan.cancelled");
      }
    }
    await ctx.db.patch("tools", toolId, {
      removedAt: now,
      removedBy: viewer._id,
    });
    await bumpCounter(ctx, "toolsActive", -1);
    await logActivity(ctx, {
      type: byAdmin ? "listing_removed" : "listing_deleted",
      actor: byAdmin ? "admin" : "user",
      actorId: viewer._id,
      toolId,
      subjectId: byAdmin ? tool.ownerId : undefined,
      at: now,
      key: activityKey.listingRemoved(toolId),
    });
  },
});

// --- helpers ---------------------------------------------------------------

/** Listings that haven't been removed, newest first. */
function activeTools(ctx: QueryCtx, category?: ToolCategory) {
  const query = category
    ? ctx.db
        .query("tools")
        .withIndex("by_category_removedAt", (q) =>
          q.eq("category", category).eq("removedAt", undefined),
        )
    : ctx.db
        .query("tools")
        .withIndex("by_removedAt", (q) => q.eq("removedAt", undefined));
  return query.order("desc");
}

/** Caps active listings per owner and how fast they can be created. */
async function assertCanListMore(ctx: QueryCtx, ownerId: Id<"users">) {
  const active = await ctx.db
    .query("tools")
    .withIndex("by_owner_removedAt", (q) =>
      q.eq("ownerId", ownerId).eq("removedAt", undefined),
    )
    .take(MAX_ACTIVE_LISTINGS);
  if (active.length >= MAX_ACTIVE_LISTINGS) {
    fail(
      "RATE_LIMITED",
      `You can have up to ${MAX_ACTIVE_LISTINGS} listings. Remove one to add another.`,
    );
  }
  // N is at most HOURLY_LIMIT_CEILING (lib/limits.ts).
  const perHour = listingsPerHour();
  const recent = await ctx.db
    .query("tools")
    .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
    .order("desc")
    .take(perHour);
  if (fullWithinHour(recent, perHour)) {
    fail(
      "RATE_LIMITED",
      "You've listed a lot of tools in the last hour. Please try again later.",
    );
  }
}

function cleanToolFields(fields: ObjectType<typeof toolFields>) {
  const name = fields.name.trim();
  const description = normaliseNewlines(fields.description).trim();
  if (name.length === 0 || name.length > LIMITS.toolName) {
    fail("INVALID", `Name must be 1-${LIMITS.toolName} characters.`);
  }
  if (description.length > LIMITS.description) {
    fail(
      "INVALID",
      `Description must be at most ${LIMITS.description} characters.`,
    );
  }
  // Names and descriptions end up in other people's emails (see lib/text).
  if (
    hasHiddenChars(name) ||
    hasHiddenChars(description, { multiline: true })
  ) {
    fail("INVALID", "Please remove hidden or control characters.");
  }
  // Descriptions stay in the app; names go into emails, where a web or
  // email address would become a link that seems to come from LendLoop.
  if (looksLikeLink(name)) {
    fail("INVALID", "Tool names can't include web or email addresses.");
  }
  return {
    name,
    description,
    category: fields.category,
    condition: fields.condition,
  };
}

async function withDetails(
  ctx: QueryCtx,
  tool: Doc<"tools">,
  viewer: ViewerWithProfile,
  today: string,
) {
  const [owner, availability, myPendingRequest] = await Promise.all([
    ctx.db.get("users", tool.ownerId),
    getAvailability(ctx, tool._id, today),
    // Lets the UI show "Request pending" instead of a request button. The
    // server still rejects a second pending request itself (loans.request).
    findMyPendingRequest(ctx, tool._id, viewer._id, today),
  ]);
  return {
    _id: tool._id,
    name: tool.name,
    category: tool.category,
    condition: tool.condition,
    description: tool.description,
    // Only the owner's display name and badge; never their email.
    owner: {
      name: owner?.name ?? "Unknown",
      isTrustedLender: owner?.isTrustedLender ?? false,
    },
    isMine: tool.ownerId === viewer._id,
    hasPendingRequest: myPendingRequest !== null,
    availability: availability.status,
    bookings: availability.bookings,
  };
}
