import { fail } from "./errors";
import type { UserIdentity } from "convex/server";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { Role, Viewer } from "./permissions";

export type ViewerWithProfile = Viewer & { user: Doc<"users"> };

/**
 * Role comes from the `role` claim in the Clerk session token, which maps to
 * Clerk `publicMetadata.role`. Anything other than exactly "admin" is a user,
 * so a missing or malformed claim fails closed.
 */
function roleFromIdentity(identity: UserIdentity): Role {
  return identity.role === "admin" ? "admin" : "user";
}

/** The signed-in user, or null when signed out / not yet stored. */
export async function getViewer(
  ctx: QueryCtx,
): Promise<ViewerWithProfile | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", identity.tokenIdentifier),
    )
    .unique();
  if (!user) return null;
  return { _id: user._id, role: roleFromIdentity(identity), user };
}

export async function requireViewer(ctx: QueryCtx): Promise<ViewerWithProfile> {
  const viewer = await getViewer(ctx);
  if (!viewer) {
    fail("UNAUTHENTICATED", "Please sign in first.");
  }
  return viewer;
}
