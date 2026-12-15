import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import { seedFillerTools } from "../convex/demo";
import { failsWith, newTest } from "./setup";

/**
 * Demo helpers used by the end-to-end setup. They are internal: only the
 * deployment admin key (CLI, dashboard, tests) can run them.
 */

// The helper schedules a backfill; these tests don't run it.
beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => vi.useRealTimers());

describe("demo:seedFillerTools", () => {
  it("lists the requested number of tools for Dan", async () => {
    const t = newTest();
    await t.mutation(internal.demo.seedFillerTools, { count: 3 });
    const tools = await t.run((ctx) => ctx.db.query("tools").collect());
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "Filler tool 001",
      "Filler tool 002",
      "Filler tool 003",
    ]);
    const owners = new Set(tools.map((tool) => tool.ownerId));
    expect(owners.size).toBe(1);
  });

  it("rejects counts outside 1 to 100", async () => {
    const t = newTest();
    for (const count of [0, -1, 1.5, 101]) {
      await expect(
        t.mutation(internal.demo.seedFillerTools, { count }),
      ).rejects.toThrow(failsWith("INVALID", /whole number from 1 to 100/));
    }
  });

  it("is internal, so browser clients can't call it", () => {
    // The deployment refuses client calls to internal functions; convex-test
    // doesn't model that, so check how the function is registered.
    expect(seedFillerTools.isInternal).toBe(true);
  });
});
