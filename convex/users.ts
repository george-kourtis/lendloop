import { cleanDisplayName, memberSearchText } from "./lib/text";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getViewer, requireViewer } from "./lib/auth";
import { fail } from "./lib/errors";
import { assertCan } from "./lib/permissions";
import { bumpCounter } from "./lib/counters";
import { activityKey, logActivity } from "./lib/activity";

/**
 * Creates (or refreshes) the `users` row for the signed-in Clerk user.
 * Called by the client right after sign-in (see `useStoreUser`).
 *
 * We chose this over a Clerk webhook because it needs no publicly reachable
 * endpoint for local development and no extra secret. The trade-off: profile
 * changes in Clerk only sync on the user's next visit.
 */
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      fail("UNAUTHENTICATED", "Please sign in first.");
    }
    // `name` and `email` are custom claims added to the Clerk session token.
    // Other users see this name, so it gets the same hidden-character rule
    // as listings (falling back to "Neighbour") and a length cap.
    const name = cleanDisplayName(identity.name);
    const email = typeof identity.email === "string" ? identity.email : "";

    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) =>
        q.eq("tokenIdentifier", identity.tokenIdentifier),
      )
      .unique();
    const searchText = memberSearchText(name, email);
    if (existing) {
      if (
        existing.name !== name ||
        existing.email !== email ||
        existing.searchText !== searchText
      ) {
        await ctx.db.patch("users", existing._id, { name, email, searchText });
      }
      return existing._id;
    }
    const id = await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      email,
      isTrustedLender: false,
      searchText,
    });
    await bumpCounter(ctx, "users", 1);
    return id;
  },
});

/** The signed-in user's own profile and role (null when not stored yet). */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return null;
    return {
      _id: viewer._id,
      name: viewer.user.name,
      role: viewer.role,
      isTrustedLender: viewer.user.isTrustedLender,
    };
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    const viewer = await requireViewer(ctx);
    assertCan(viewer, { action: "user.setTrustedLender" });
    const user = await ctx.db.get("users", userId);
    if (!user) fail("NOT_FOUND", "User not found.");
    if (user.isTrustedLender === trusted) return;
    await ctx.db.patch("users", userId, { isTrustedLender: trusted });
    await bumpCounter(ctx, "trustedLenders", trusted ? 1 : -1);
    const now = Date.now();
    await logActivity(ctx, {
      type: trusted ? "badge_granted" : "badge_revoked",
      actor: "admin",
      actorId: viewer._id,
      subjectId: userId,
      at: now,
      key: activityKey.badgeChanged(userId, now),
    });
  },
});
