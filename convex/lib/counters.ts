import type { MutationCtx, QueryCtx } from "../_generated/server";
import { COUNTERS, type CounterName } from "./constants";

/**
 * Running totals for the admin pages (counters table). Each counter is one
 * small document, updated in the same transaction as the change it counts,
 * so it can't drift from a committed write. admin.backfill recounts them.
 */
export async function bumpCounter(
  ctx: MutationCtx,
  name: CounterName,
  delta: number,
) {
  if (delta === 0) return;
  const row = await ctx.db
    .query("counters")
    .withIndex("by_name", (q) => q.eq("name", name))
    .unique();
  if (row) {
    await ctx.db.patch("counters", row._id, {
      value: Math.max(0, row.value + delta),
    });
  } else {
    await ctx.db.insert("counters", { name, value: Math.max(0, delta) });
  }
}

export async function setCounter(
  ctx: MutationCtx,
  name: CounterName,
  value: number,
) {
  const row = await ctx.db
    .query("counters")
    .withIndex("by_name", (q) => q.eq("name", name))
    .unique();
  if (row) await ctx.db.patch("counters", row._id, { value });
  else await ctx.db.insert("counters", { name, value });
}

export async function readCounters(
  ctx: QueryCtx,
): Promise<Record<CounterName, number>> {
  const rows = await ctx.db.query("counters").take(COUNTERS.length);
  const out = Object.fromEntries(COUNTERS.map((c) => [c, 0])) as Record<
    CounterName,
    number
  >;
  for (const r of rows) out[r.name] = r.value;
  return out;
}
