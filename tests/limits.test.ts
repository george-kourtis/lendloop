import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import {
  HOURLY_LIMIT_CEILING,
  MAX_LISTINGS_PER_HOUR,
  MAX_REQUESTS_PER_HOUR,
} from "../convex/lib/constants";
import { hourlyLimit } from "../convex/lib/limits";
import { day, failsWith, newTest, seedNeighbours as setup } from "./setup";

/**
 * The hourly listing and request limits, and their optional env overrides
 * (LENDLOOP_MAX_LISTINGS_PER_HOUR, LENDLOOP_MAX_REQUESTS_PER_HOUR,
 * LENDLOOP_MAX_REQUEST_EMAILS_PER_LENDER_HOUR), on real
 * Convex functions. The defaults themselves are covered in rules.test.ts and
 * loans.test.ts.
 */

// Scheduled notifications are queued but never run in these tests.
beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const listing = (name: string) => ({
  name,
  category: "other" as const,
  condition: "good" as const,
  description: "",
});

const rateLimited = failsWith("RATE_LIMITED", /in the last hour/);

describe("hourlyLimit", () => {
  it("uses a whole number from 1 to the ceiling", () => {
    expect(hourlyLimit("1", 10)).toBe(1);
    expect(hourlyLimit("200", 10)).toBe(200);
    expect(hourlyLimit(" 25 ", 10)).toBe(25);
    expect(hourlyLimit(String(HOURLY_LIMIT_CEILING), 10)).toBe(
      HOURLY_LIMIT_CEILING,
    );
  });

  it("keeps the default for anything else, so a typo can't lift a limit", () => {
    for (const raw of [
      undefined,
      "",
      "  ",
      "0",
      "-5",
      "1.5",
      "1e3",
      "ten",
      "Infinity",
      String(HOURLY_LIMIT_CEILING + 1),
    ]) {
      expect(hourlyLimit(raw, 10), String(raw)).toBe(10);
    }
  });
});

describe("listings per hour", () => {
  it("can be raised with LENDLOOP_MAX_LISTINGS_PER_HOUR", async () => {
    vi.stubEnv("LENDLOOP_MAX_LISTINGS_PER_HOUR", "12");
    const { bob } = await setup();
    for (let i = 0; i < 12; i++) {
      await bob.mutation(api.tools.create, listing(`Tool ${i}`));
    }
    await expect(
      bob.mutation(api.tools.create, listing("One too many")),
    ).rejects.toThrow(rateLimited);
  });

  it("keeps the default when the override is invalid", async () => {
    vi.stubEnv("LENDLOOP_MAX_LISTINGS_PER_HOUR", "0");
    const { bob } = await setup();
    for (let i = 0; i < MAX_LISTINGS_PER_HOUR; i++) {
      await bob.mutation(api.tools.create, listing(`Tool ${i}`));
    }
    await expect(
      bob.mutation(api.tools.create, listing("One too many")),
    ).rejects.toThrow(rateLimited);
  });

  it("a raised limit doesn't let signed-out callers list", async () => {
    vi.stubEnv("LENDLOOP_MAX_LISTINGS_PER_HOUR", "500");
    const t = newTest();
    await expect(
      t.mutation(api.tools.create, listing("Anonymous")),
    ).rejects.toThrow(failsWith("UNAUTHENTICATED", /sign in/i));
  });
});

describe("requests per hour", () => {
  /** `n` tools owned by Alice, inserted directly (listing limits aside). */
  async function aliceTools(n: number) {
    const { t, bob, toolId } = await setup();
    const tools = await t.run(async (ctx) => {
      const drill = await ctx.db.get("tools", toolId);
      if (!drill) throw new Error("seed tool missing");
      const ids: Id<"tools">[] = [];
      for (let i = 0; i < n; i++) {
        ids.push(
          await ctx.db.insert("tools", {
            ownerId: drill.ownerId,
            name: `Tool ${i}`,
            category: "other",
            condition: "good",
            description: "",
          }),
        );
      }
      return ids;
    });
    return { t, bob, tools };
  }

  const ask = (toolId: Id<"tools">) => ({
    toolId,
    startDate: day(1),
    endDate: day(1),
  });

  it("can be raised with LENDLOOP_MAX_REQUESTS_PER_HOUR", async () => {
    vi.stubEnv("LENDLOOP_MAX_REQUESTS_PER_HOUR", "12");
    const { bob, tools } = await aliceTools(13);
    for (const toolId of tools.slice(0, 12)) {
      await bob.mutation(api.loans.request, ask(toolId));
    }
    const last = tools.at(-1);
    if (!last) throw new Error("no tools");
    await expect(bob.mutation(api.loans.request, ask(last))).rejects.toThrow(
      rateLimited,
    );
  });

  it("keeps the default when the override is invalid", async () => {
    vi.stubEnv("LENDLOOP_MAX_REQUESTS_PER_HOUR", "lots");
    const { bob, tools } = await aliceTools(MAX_REQUESTS_PER_HOUR + 1);
    for (const toolId of tools.slice(0, MAX_REQUESTS_PER_HOUR)) {
      await bob.mutation(api.loans.request, ask(toolId));
    }
    const last = tools.at(-1);
    if (!last) throw new Error("no tools");
    await expect(bob.mutation(api.loans.request, ask(last))).rejects.toThrow(
      rateLimited,
    );
  });

  it("a raised limit doesn't let signed-out callers request", async () => {
    vi.stubEnv("LENDLOOP_MAX_REQUESTS_PER_HOUR", "500");
    const { t, tools } = await aliceTools(1);
    const first = tools[0];
    if (!first) throw new Error("no tools");
    await expect(t.mutation(api.loans.request, ask(first))).rejects.toThrow(
      failsWith("UNAUTHENTICATED", /sign in/i),
    );
  });
});

describe("request emails per lender", () => {
  it("can be changed with LENDLOOP_MAX_REQUEST_EMAILS_PER_LENDER_HOUR", async () => {
    vi.stubEnv("LENDLOOP_MAX_REQUEST_EMAILS_PER_LENDER_HOUR", "2");
    const { t, toolId } = await setup();
    for (const name of ["x", "y", "z"]) {
      const borrower = t.withIdentity({
        subject: name,
        name,
        email: `${name}@example.com`,
      });
      await borrower.mutation(api.users.store, {});
      await borrower.mutation(api.loans.request, {
        toolId,
        startDate: day(1),
        endDate: day(1),
      });
    }
    // Three requests exist; the lender was emailed about two.
    const queued = await t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).map(
        (f) => (f.args[0] as { event: string }).event,
      ),
    );
    expect(queued).toEqual(["loan.requested", "loan.requested"]);
    expect(
      await t.run(
        async (ctx) => (await ctx.db.query("loans").collect()).length,
      ),
    ).toBe(3);
  });
});
