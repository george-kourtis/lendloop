import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FunctionReference } from "convex/server";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { MAX_LIST_RESULTS, type ToolCategory } from "../convex/lib/constants";
import {
  day,
  failsWith,
  firstPage,
  seedNeighbours as setup,
  todayArgs,
} from "./setup";

/**
 * The browse lists (All tools, the public list), the tabs of Incoming
 * requests and My requests, and the admin lists are paginated. These tests page through them the way usePaginatedQuery does,
 * following continueCursor until isDone, and check nothing is skipped,
 * repeated or let through that shouldn't be.
 */

beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => vi.useRealTimers());

type Page<T> = { page: T[]; isDone: boolean; continueCursor: string };
type Caller = {
  query: <T>(
    fn: FunctionReference<"query">,
    args: Record<string, unknown>,
  ) => Promise<T>;
};

/** Every item from every page, plus the size of each page. */
async function readAll<T>(
  caller: unknown,
  fn: FunctionReference<"query">,
  numItems: number,
  args: Record<string, unknown> = {},
) {
  const items: T[] = [];
  const sizes: number[] = [];
  let cursor: string | null = null;
  for (let guard = 0; guard < 100; guard++) {
    const result: Page<T> = await (caller as Caller).query<Page<T>>(fn, {
      ...args,
      paginationOpts: { numItems, cursor },
    });
    items.push(...result.page);
    sizes.push(result.page.length);
    if (result.isDone) return { items, sizes };
    cursor = result.continueCursor;
  }
  throw new Error("pagination never finished");
}

/** Lists `count` tools for the given owner, bypassing the listing caps. */
async function insertTools(
  t: Awaited<ReturnType<typeof setup>>["t"],
  ownerId: Id<"users">,
  count: number,
  category: ToolCategory = "other",
) {
  return t.run(async (ctx) => {
    const ids: Id<"tools">[] = [];
    for (let i = 0; i < count; i++) {
      ids.push(
        await ctx.db.insert("tools", {
          ownerId,
          name: `${category} ${i}`,
          category,
          condition: "good",
          description: "",
        }),
      );
    }
    return ids;
  });
}

type ToolItem = { _id: Id<"tools">; name: string; category: string };

describe("All tools", () => {
  it("pages through every active listing, newest first, without repeats", async () => {
    const { t, alice, bob, toolId: drill } = await setup();
    const aliceId = await alice.mutation(api.users.store, {});
    const ids = await insertTools(t, aliceId, 25);
    // Removed listings never show up, on any page.
    for (const toolId of ids.slice(0, 3)) {
      await alice.mutation(api.tools.remove, { toolId });
    }

    const { items, sizes } = await readAll<ToolItem>(
      bob,
      api.tools.list,
      10,
      todayArgs,
    );
    const expected = [...ids.slice(3).reverse(), drill];
    expect(items.map((i) => i._id)).toEqual(expected);
    expect(sizes).toEqual([10, 10, 3]);
  });

  it("filters by category across pages", async () => {
    const { t, alice, bob } = await setup();
    const aliceId = await alice.mutation(api.users.store, {});
    const garden = await insertTools(t, aliceId, 12, "garden");
    await insertTools(t, aliceId, 7, "kitchen");
    await alice.mutation(api.tools.remove, { toolId: garden[0]! });

    const { items } = await readAll<ToolItem>(bob, api.tools.list, 5, {
      ...todayArgs,
      category: "garden",
    });
    expect(items.map((i) => i._id)).toEqual(garden.slice(1).reverse());
  });
});

describe("public list", () => {
  it("has no cap: every available tool is reachable, past the old 200 limit", async () => {
    const { t, alice } = await setup();
    const aliceId = await alice.mutation(api.users.store, {});
    await insertTools(t, aliceId, 230);

    const { items } = await readAll<ToolItem>(
      t,
      api.tools.listPublic,
      100,
      todayArgs,
    );
    expect(items).toHaveLength(231); // 230 + the seeded drill
    expect(new Set(items.map((i) => i._id)).size).toBe(231);
  });

  it("leaves out tools on loan today, so pages can come back short", async () => {
    const { t, alice, bob } = await setup();
    const aliceId = await alice.mutation(api.users.store, {});
    const ids = await insertTools(t, aliceId, 6);
    // The newest three are out on loan today.
    for (const toolId of ids.slice(3)) {
      const loanId = await bob.mutation(api.loans.request, {
        toolId,
        startDate: day(0),
        endDate: day(1),
      });
      await alice.mutation(api.loans.approve, { loanId });
    }

    const { items, sizes } = await readAll<ToolItem>(
      t,
      api.tools.listPublic,
      3,
      todayArgs,
    );
    expect(sizes[0]).toBe(0); // the first page was all on loan...
    expect(items.map((i) => i._id)).toEqual(
      expect.arrayContaining(ids.slice(0, 3)),
    );
    expect(items).toHaveLength(4); // ...the rest (and the drill) still come
    for (const onLoan of ids.slice(3)) {
      expect(items.map((i) => i._id)).not.toContain(onLoan);
    }
  });

  it("caps the page size whatever the client asks for", async () => {
    const { t, alice } = await setup();
    const aliceId = await alice.mutation(api.users.store, {});
    await insertTools(t, aliceId, 120);
    const first = await t.query(api.tools.listPublic, {
      ...todayArgs,
      paginationOpts: { numItems: 10_000, cursor: null },
    });
    expect(first.page).toHaveLength(100);
    expect(first.isDone).toBe(false);
  });
});

describe("admin lists", () => {
  it("pages through every loan, newest first", async () => {
    const { t, alice, bob, admin } = await setup();
    const aliceId = await alice.mutation(api.users.store, {});
    const toolIds = await insertTools(t, aliceId, 7);
    const loanIds = [];
    for (const toolId of toolIds) {
      loanIds.push(
        await bob.mutation(api.loans.request, {
          toolId,
          startDate: day(1),
          endDate: day(2),
        }),
      );
    }
    const { items, sizes } = await readAll<{ _id: string }>(
      admin,
      api.admin.loans,
      3,
      todayArgs,
    );
    expect(items.map((l) => l._id)).toEqual(loanIds.reverse());
    expect(sizes).toEqual([3, 3, 1]);
  });

  it("pages through every member", async () => {
    const { t, admin } = await setup();
    for (let i = 0; i < 9; i++) {
      await t
        .withIdentity({ subject: `m${i}`, name: `Member ${i}`, email: "" })
        .mutation(api.users.store, {});
    }
    const { items } = await readAll<{ name: string; email: string }>(
      admin,
      api.admin.members,
      4,
    );
    expect(items).toHaveLength(13); // the 4 seeded neighbours + 9
    expect(new Set(items.map((u) => u.name)).size).toBe(13);
  });
});

describe("Incoming requests and My requests", () => {
  /**
   * Alice lends, Bob borrows: 5 open requests, 2 expired ones the daily job
   * hasn't closed yet, 3 approved loans and 3 closed ones, inserted
   * directly (the hourly request limit would stop this many requests).
   */
  async function loansOfEveryKind() {
    const n = await setup();
    const aliceId = await n.alice.mutation(api.users.store, {});
    const bobId = await n.bob.mutation(api.users.store, {});
    const toolIds = await insertTools(n.t, aliceId, 13);
    // Mixed, so a tab can't pass by being a contiguous run of rows.
    const kinds = [
      "waiting",
      "active",
      "expired",
      "declined",
      "waiting",
      "waiting",
      "active",
      "returned",
      "expired",
      "waiting",
      "cancelled",
      "active",
      "waiting",
    ] as const;
    const ids = { waiting: [], active: [], history: [] } as Record<
      "waiting" | "active" | "history",
      Id<"loans">[]
    >;
    for (const [i, k] of kinds.entries()) {
      const loanId = await n.t.run((ctx) =>
        ctx.db.insert("loans", {
          toolId: toolIds[i]!,
          ownerId: aliceId,
          borrowerId: bobId,
          startDate: k === "expired" ? day(-1) : day(1),
          endDate: day(2),
          status:
            k === "waiting" || k === "expired"
              ? "pending"
              : k === "active"
                ? "approved"
                : k,
        }),
      );
      const tab = k === "waiting" || k === "active" ? k : "history";
      ids[tab].unshift(loanId); // newest first
    }
    return { ...n, ids };
  }

  it("splits each member's loans into tabs and pages through them, newest first", async () => {
    const { alice, bob, ids } = await loansOfEveryKind();
    for (const [caller, list] of [
      [alice, api.loans.incoming],
      [bob, api.loans.myRequests],
    ] as const) {
      for (const section of ["waiting", "active", "history"] as const) {
        const { items } = await readAll<{ _id: string }>(caller, list, 2, {
          ...todayArgs,
          section,
        });
        expect(items.map((l) => l._id)).toEqual(ids[section]);
      }
    }
  });

  it("counts the waiting and active tabs, and says whether history has any", async () => {
    const { alice, bob, carol } = await loansOfEveryKind();
    const expected = {
      waiting: { count: 5, more: false },
      active: { count: 3, more: false },
      hasHistory: true,
    };
    expect(
      await alice.query(api.loans.sectionCounts, {
        ...todayArgs,
        side: "lender",
      }),
    ).toEqual(expected);
    expect(
      await bob.query(api.loans.sectionCounts, {
        ...todayArgs,
        side: "borrower",
      }),
    ).toEqual(expected);
    // Alice borrowed nothing, and the nav badge agrees with her waiting tab.
    expect(
      await alice.query(api.loans.sectionCounts, {
        ...todayArgs,
        side: "borrower",
      }),
    ).toEqual({
      waiting: { count: 0, more: false },
      active: { count: 0, more: false },
      hasHistory: false,
    });
    expect(await alice.query(api.loans.pendingIncomingCount, todayArgs)).toBe(
      5,
    );
    expect(
      await carol.query(api.loans.sectionCounts, {
        ...todayArgs,
        side: "lender",
      }),
    ).toMatchObject({ hasHistory: false, waiting: { count: 0 } });
  });

  it("caps a count and says there are more", async () => {
    const { t, alice } = await setup();
    const aliceId = await alice.mutation(api.users.store, {});
    const [toolId] = await insertTools(t, aliceId, 1);
    await t.run(async (ctx) => {
      for (let i = 0; i <= MAX_LIST_RESULTS; i++) {
        await ctx.db.insert("loans", {
          toolId: toolId!,
          ownerId: aliceId,
          borrowerId: aliceId,
          startDate: day(1),
          endDate: day(2),
          status: "approved",
        });
      }
    });
    const counts = await alice.query(api.loans.sectionCounts, {
      ...todayArgs,
      side: "lender",
    });
    expect(counts.active).toEqual({ count: MAX_LIST_RESULTS, more: true });
  });

  it("shows nobody else's loans, and nothing when signed out", async () => {
    const { t, carol } = await loansOfEveryKind();
    for (const list of [api.loans.incoming, api.loans.myRequests]) {
      for (const section of ["waiting", "active", "history"] as const) {
        const args = { ...firstPage, ...todayArgs, section };
        expect((await carol.query(list, args)).page).toEqual([]);
        await expect(t.query(list, args)).rejects.toThrow(
          failsWith("UNAUTHENTICATED", /sign in/),
        );
      }
    }
    await expect(
      t.query(api.loans.sectionCounts, { ...todayArgs, side: "lender" }),
    ).rejects.toThrow(failsWith("UNAUTHENTICATED", /sign in/));
  });
});
