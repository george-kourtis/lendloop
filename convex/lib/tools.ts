import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { fail } from "./errors";

/** Loads a listing that still exists (not soft-deleted), or fails NOT_FOUND. */
export async function getActiveTool(ctx: QueryCtx, toolId: Id<"tools">) {
  const tool = await ctx.db.get("tools", toolId);
  if (!tool || tool.removedAt !== undefined)
    fail("NOT_FOUND", "Tool not found.");
  return tool;
}
