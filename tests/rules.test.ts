import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import {
  cleanDisplayName,
  hasHiddenChars,
  looksLikeLink,
} from "../convex/lib/text";
import {
  day,
  newTest,
  seedNeighbours as setup,
  failsWith,
  firstPage,
  todayArgs,
  loansIn,
} from "./setup";

/**
 * Business rules on real Convex functions that the other files don't cover:
 * listing limits, text rules, overdue loans, removing listings and the
 * status transitions each action allows. Errors are checked by code, not
 * just by message text.
 */

beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => vi.useRealTimers());

const code = (c: string) =>
  expect.objectContaining({ data: expect.objectContaining({ code: c }) });

const listing = (name: string) => ({
  name,
  category: "other" as const,
  condition: "good" as const,
  description: "",
});

describe("listing limits", () => {
  it("caps how many tools one person can list per hour", async () => {
    const { bob } = await setup();
    for (let i = 0; i < 10; i++) {
      await bob.mutation(api.tools.create, listing(`Tool ${i}`));
    }
    await expect(
      bob.mutation(api.tools.create, listing("One too many")),
    ).rejects.toThrow(code("RATE_LIMITED"));
  });

  it("caps active listings per person", async () => {
    const { t, bob } = await setup();
    const bobId = await bob.mutation(api.users.store, {});
    await t.run(async (ctx) => {
      for (let i = 0; i < 50; i++) {
        await ctx.db.insert("tools", { ...listing(`T${i}`), ownerId: bobId });
      }
    });
    // The active cap is checked first, so its own message comes back.
    await expect(
      bob.mutation(api.tools.create, listing("51st")),
    ).rejects.toThrow(failsWith("RATE_LIMITED", /up to 50 listings/));
  });
});

describe("text rules", () => {
  it("rejects disguising characters but allows emoji and line breaks", () => {
    expect(hasHiddenChars("Drill‮evil")).toBe(true); // bidi override
    expect(hasHiddenChars("Drill​x")).toBe(true); // zero-width space
    expect(hasHiddenChars("Tent 👨‍👩‍👧")).toBe(false); // ZWJ emoji
    expect(hasHiddenChars("a\tb")).toBe(true); // single-line: no tabs
    expect(hasHiddenChars("a\tb\r\nc", { multiline: true })).toBe(false);
  });

  it("spots anything a mail client would turn into a link", () => {
    for (const linky of [
      "Drill: verify ID at https://evil.example",
      "Drill www.evil",
      "Drill, mail me@evil.example",
      "Drill evil.com",
      "Drill EVIL.CO.UK/verify",
    ]) {
      expect(looksLikeLink(linky), linky).toBe(true);
    }
    for (const fine of [
      "18V cordless drill",
      "Ladder 3.5 m",
      "St. Albans hedge trimmer",
      "Drill (e.g. for brick)",
      "Saw - 2.0",
      "Kärcher pressure washer",
    ]) {
      expect(looksLikeLink(fine), fine).toBe(false);
    }
  });

  it("refuses tool names with links and hides link-like display names", async () => {
    const { alice } = await setup();
    for (const name of ["Drill https://evil.example", "Drill evil.com"]) {
      await expect(
        alice.mutation(api.tools.create, listing(name)),
      ).rejects.toThrow(failsWith("INVALID", /web or email addresses/));
    }
    const toolId = await alice.mutation(api.tools.create, listing("Drill"));
    await expect(
      alice.mutation(api.tools.update, {
        toolId,
        ...listing("Drill at bit.ly"),
      }),
    ).rejects.toThrow(failsWith("INVALID", /web or email addresses/));
    // Descriptions stay in the app, so an address there is fine.
    await alice.mutation(api.tools.create, {
      ...listing("Sander"),
      description: "Manual at example.com/manual",
    });
    expect(cleanDisplayName("Dan from evil.com")).toBe("Neighbour");
    expect(cleanDisplayName("J. R. Smith")).toBe("J. R. Smith");
  });

  it("stores descriptions with plain \\n line breaks", async () => {
    const { alice } = await setup();
    const toolId = await alice.mutation(api.tools.create, {
      ...listing("Saw"),
      description: "Line one\r\nLine two",
    });
    const mine = await alice.query(api.tools.mine, todayArgs);
    expect(mine.find((t) => t._id === toolId)?.description).toBe(
      "Line one\nLine two",
    );
  });

  it("cleans display names that other people see", async () => {
    expect(cleanDisplayName("  Alice  ")).toBe("Alice");
    expect(cleanDisplayName("Bob‮evil")).toBe("Neighbour");
    expect(cleanDisplayName("")).toBe("Neighbour");
    expect(cleanDisplayName(undefined)).toBe("Neighbour");
    const long = cleanDisplayName("x".repeat(100));
    expect(Array.from(long)).toHaveLength(60);
    expect(long.endsWith("…")).toBe(true);

    const t = newTest();
    const sneaky = t.withIdentity({
      subject: "sneaky",
      name: "Admin‮",
      email: "s@example.com",
    });
    await sneaky.mutation(api.users.store, {});
    expect((await sneaky.query(api.users.me, {}))?.name).toBe("Neighbour");
  });
});

describe("overdue loans", () => {
  it("a tool still out on an overdue loan can't be booked for today", async () => {
    const { t, alice, bob, carol, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(0),
    });
    await alice.mutation(api.loans.approve, { loanId });
    await t.run((ctx) =>
      ctx.db.patch(loanId, { startDate: day(-4), endDate: day(-2) }),
    );
    await expect(
      carol.mutation(api.loans.request, {
        toolId,
        startDate: day(0),
        endDate: day(1),
      }),
    ).rejects.toThrow(failsWith("CONFLICT", /overdue/));
    // From tomorrow is fine: the lender may mark it returned by then.
    await expect(
      carol.mutation(api.loans.request, {
        toolId,
        startDate: day(1),
        endDate: day(2),
      }),
    ).resolves.toBeDefined();
  });
});

describe("removing a listing", () => {
  it.each(["active", "overdue"])(
    "an owner cannot remove a tool during an %s loan",
    async (state) => {
      const { t, alice, bob, toolId } = await setup();
      const loanId = await bob.mutation(api.loans.request, {
        toolId,
        startDate: day(0),
        endDate: day(1),
      });
      await alice.mutation(api.loans.approve, { loanId });
      if (state === "overdue") {
        await t.run((ctx) =>
          ctx.db.patch(loanId, { startDate: day(-4), endDate: day(-2) }),
        );
      }
      await expect(
        alice.mutation(api.tools.remove, { toolId }),
      ).rejects.toThrow(code("CONFLICT"));
      // Asking to moderate doesn't help a member.
      await expect(
        alice.mutation(api.tools.remove, { toolId, moderate: true }),
      ).rejects.toThrow(code("FORBIDDEN"));
    },
  );

  it.each(["active", "overdue"])(
    "an admin can remove their own listing during an %s loan",
    async (state) => {
      const { t, bob, carol, admin } = await setup();
      const toolId = await admin.mutation(
        api.tools.create,
        listing("Admin's saw"),
      );
      const loanId = await bob.mutation(api.loans.request, {
        toolId,
        startDate: day(0),
        endDate: day(0),
      });
      await admin.mutation(api.loans.approve, { loanId });
      if (state === "overdue") {
        await t.run((ctx) =>
          ctx.db.patch(loanId, { startDate: day(-4), endDate: day(-2) }),
        );
      }
      await expect(
        carol.mutation(api.tools.remove, { toolId, moderate: true }),
      ).rejects.toThrow(code("FORBIDDEN"));
      // On their own listings page an admin is just an owner.
      await expect(
        admin.mutation(api.tools.remove, { toolId }),
      ).rejects.toThrow(code("CONFLICT"));

      await admin.mutation(api.tools.remove, { toolId, moderate: true });

      const [loan] = await loansIn(admin, api.loans.incoming);
      expect(loan).toMatchObject({
        _id: loanId,
        status: "approved",
        tool: { removed: true },
      });
      const entry = await t.run((ctx) =>
        ctx.db
          .query("activityLog")
          .withIndex("by_key", (q) => q.eq("key", `listing_removed:${toolId}`))
          .unique(),
      );
      expect(entry).toMatchObject({ type: "listing_deleted", actor: "user" });
      const due = await t.mutation(internal.reminders.claimDueReminders, {
        today: day(0),
        now: Date.now(),
      });
      expect(due.length).toBeGreaterThan(0);
      expect(due.every((r) => r.loanId === loanId)).toBe(true);

      await admin.mutation(api.loans.markReturned, { loanId });
      expect(await t.run((ctx) => ctx.db.get("loans", loanId))).toMatchObject({
        status: "returned",
      });
      const after = await t.mutation(internal.reminders.claimDueReminders, {
        today: day(0),
        now: Date.now(),
      });
      expect(after).toHaveLength(0);
    },
  );

  it("an admin can remove it while out on loan; the loan stays open", async () => {
    const { t, alice, bob, carol, admin, toolId } = await setup();
    const active = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(1),
    });
    await alice.mutation(api.loans.approve, { loanId: active });
    const later = await carol.mutation(api.loans.request, {
      toolId,
      startDate: day(5),
      endDate: day(6),
    });

    await expect(admin.mutation(api.tools.remove, { toolId })).rejects.toThrow(
      code("CONFLICT"),
    );
    await admin.mutation(api.tools.remove, { toolId, moderate: true });

    const loans = await t.run(async (ctx) => ({
      active: await ctx.db.get("loans", active),
      later: await ctx.db.get("loans", later),
    }));
    expect(loans.active).toMatchObject({ status: "approved" });
    expect(loans.active!.closedReason).toBeUndefined();
    expect(loans.later).toMatchObject({
      status: "cancelled",
      closedReason: "listing_removed",
    });
    // The lender still sees it and can close it as usual.
    const [aliceLoan] = await loansIn(alice, api.loans.incoming);
    expect(aliceLoan).toMatchObject({ _id: active, status: "approved" });
    expect(aliceLoan!.tool.removed).toBe(true);
    await alice.mutation(api.loans.markReturned, { loanId: active });
  });

  it("an admin can remove it during an overdue loan; reminders keep going", async () => {
    const { t, alice, bob, admin, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(0),
    });
    await alice.mutation(api.loans.approve, { loanId });
    await t.run((ctx) =>
      ctx.db.patch(loanId, { startDate: day(-6), endDate: day(-4) }),
    );

    await admin.mutation(api.tools.remove, { toolId, moderate: true });

    const due = await t.mutation(internal.reminders.claimDueReminders, {
      today: day(0),
      now: Date.now(),
    });
    expect(due.map((r) => `${r.type} ${r.loanId}`).sort()).toEqual([
      `overdue ${loanId}`,
      `overdue_owner ${loanId}`,
    ]);
    // The admin closes it for the absent lender.
    await admin.mutation(api.loans.markReturned, { loanId });
    const loan = await t.run((ctx) => ctx.db.get("loans", loanId));
    expect(loan).toMatchObject({ status: "returned" });
    const after = await t.mutation(internal.reminders.claimDueReminders, {
      today: day(0),
      now: Date.now(),
    });
    expect(after).toHaveLength(0);
  });

  it("cancels future loans and tells the borrower why", async () => {
    const { alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(3),
      endDate: day(4),
    });
    await alice.mutation(api.loans.approve, { loanId });
    await alice.mutation(api.tools.remove, { toolId });
    const [loan] = await loansIn(bob, api.loans.myRequests);
    expect(loan).toMatchObject({
      status: "cancelled",
      closedReason: "listing_removed",
    });
    expect(loan!.tool.removed).toBe(true);
  });

  it("cancels every pending request, even hundreds of them", async () => {
    const { t, alice, bob, toolId } = await setup();
    // More than any read cap; inserted directly to keep the test fast.
    await t.run(async (ctx) => {
      const tool = await ctx.db.get("tools", toolId);
      for (let i = 0; i < 600; i++)
        await ctx.db.insert("loans", {
          toolId,
          ownerId: tool!.ownerId,
          borrowerId: tool!.ownerId,
          startDate: day(10),
          endDate: day(10),
          status: "pending",
        });
    });
    await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    await alice.mutation(api.tools.remove, { toolId });
    const stillPending = await t.run((ctx) =>
      ctx.db
        .query("loans")
        .withIndex("by_tool_status", (q) =>
          q.eq("toolId", toolId).eq("status", "pending"),
        )
        .collect(),
    );
    expect(stillPending).toHaveLength(0);
    const [bobs] = await loansIn(bob, api.loans.myRequests);
    expect(bobs).toMatchObject({
      status: "cancelled",
      closedReason: "listing_removed",
    });
  });

  it("a removed listing can't be requested, edited or removed again", async () => {
    const { alice, bob, toolId } = await setup();
    await alice.mutation(api.tools.remove, { toolId });
    expect(
      (await bob.query(api.tools.list, { ...firstPage, ...todayArgs })).page,
    ).toHaveLength(0);
    expect(await alice.query(api.tools.mine, todayArgs)).toHaveLength(0);
    await expect(
      bob.mutation(api.loans.request, {
        toolId,
        startDate: day(1),
        endDate: day(1),
      }),
    ).rejects.toThrow(code("NOT_FOUND"));
    await expect(
      alice.mutation(api.tools.update, { toolId, ...listing("Again") }),
    ).rejects.toThrow(code("NOT_FOUND"));
    await expect(alice.mutation(api.tools.remove, { toolId })).rejects.toThrow(
      code("NOT_FOUND"),
    );
  });
});

describe("editing a listing", () => {
  it.each([
    ["upcoming", day(2), day(3)],
    ["in progress", day(0), day(1)],
  ])(
    "an owner cannot edit a tool with an %s approved loan",
    async (_state, startDate, endDate) => {
      const { alice, bob, toolId } = await setup();
      const loanId = await bob.mutation(api.loans.request, {
        toolId,
        startDate,
        endDate,
      });
      await alice.mutation(api.loans.approve, { loanId });
      await expect(
        alice.mutation(api.tools.update, { toolId, ...listing("Renamed") }),
      ).rejects.toThrow(failsWith("CONFLICT", /approved loan/));
      const [loan] = await loansIn(bob, api.loans.myRequests);
      expect(loan).toMatchObject({ tool: { name: "Cordless drill" } });
    },
  );

  it("a pending request doesn't block editing", async () => {
    const { alice, bob, toolId } = await setup();
    await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(2),
      endDate: day(3),
    });
    await alice.mutation(api.tools.update, { toolId, ...listing("Renamed") });
    const mine = await alice.query(api.tools.mine, todayArgs);
    expect(mine.find((t) => t._id === toolId)?.name).toBe("Renamed");
  });

  it("editing is allowed again once the loan is returned", async () => {
    const { alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(1),
    });
    await alice.mutation(api.loans.approve, { loanId });
    await alice.mutation(api.loans.markReturned, { loanId });
    await alice.mutation(api.tools.update, { toolId, ...listing("Renamed") });
    const mine = await alice.query(api.tools.mine, todayArgs);
    expect(mine.find((t) => t._id === toolId)?.name).toBe("Renamed");
  });

  it("a non-owner still gets FORBIDDEN, not CONFLICT", async () => {
    const { alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(1),
    });
    await alice.mutation(api.loans.approve, { loanId });
    await expect(
      bob.mutation(api.tools.update, { toolId, ...listing("Mine now") }),
    ).rejects.toThrow(code("FORBIDDEN"));
  });
});

describe("status transitions", () => {
  it("each action only works from the right status", async () => {
    const { alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(2),
      endDate: day(3),
    });
    await alice.mutation(api.loans.decline, { loanId });
    await expect(alice.mutation(api.loans.approve, { loanId })).rejects.toThrow(
      code("CONFLICT"),
    );
    await expect(alice.mutation(api.loans.decline, { loanId })).rejects.toThrow(
      code("CONFLICT"),
    );
    await expect(bob.mutation(api.loans.cancel, { loanId })).rejects.toThrow(
      code("CONFLICT"),
    );
  });

  it("a loan can't be marked returned before it starts", async () => {
    const { alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(2),
      endDate: day(3),
    });
    await alice.mutation(api.loans.approve, { loanId });
    await expect(
      alice.mutation(api.loans.markReturned, { loanId }),
    ).rejects.toThrow(code("INVALID"));
  });

  it("the borrower can cancel an approved loan the day before, not on the day", async () => {
    const { alice, bob, toolId } = await setup();
    const tomorrow = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(1),
    });
    await alice.mutation(api.loans.approve, { loanId: tomorrow });
    await bob.mutation(api.loans.cancel, { loanId: tomorrow });

    const today = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(0),
    });
    await alice.mutation(api.loans.approve, { loanId: today });
    await expect(
      bob.mutation(api.loans.cancel, { loanId: today }),
    ).rejects.toThrow(code("CONFLICT"));

    const statuses = (await loansIn(bob, api.loans.myRequests)).map((l) => [
      l._id,
      l.status,
    ]);
    expect(statuses).toEqual(
      expect.arrayContaining([
        [tomorrow, "cancelled"],
        [today, "approved"],
      ]),
    );
  });
});
