import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import {
  day,
  seedNeighbours as setup,
  failsWith,
  firstPage,
  todayArgs,
  loansIn,
} from "./setup";

/**
 * Loan and listing rules (beyond who may do what): overlaps, dates,
 * cancellations, closed reasons, the overlap warning and the rate limit.
 * Real Convex functions against an in-memory database.
 */

// Scheduled notifications are queued but never run in these tests.
beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => vi.useRealTimers());

describe("loan rules", () => {
  it("the borrower can cancel an approved loan until it starts", async () => {
    const { alice, bob, toolId } = await setup();
    const future = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(3),
      endDate: day(4),
    });
    await alice.mutation(api.loans.approve, { loanId: future });
    await bob.mutation(api.loans.cancel, { loanId: future });

    const started = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(1),
    });
    await alice.mutation(api.loans.approve, { loanId: started });
    // Once the tool is with the borrower, only the lender closes the loan.
    await expect(
      bob.mutation(api.loans.cancel, { loanId: started }),
    ).rejects.toThrow(failsWith("CONFLICT", /already started/));
  });

  it("takes the member's own date only if it is today somewhere", async () => {
    // 20:00 UTC: tomorrow already in Kiribati (UTC+14), yesterday nowhere.
    vi.useFakeTimers({
      toFake: ["Date", "setTimeout", "clearTimeout"],
      now: Date.parse("2026-12-04T20:00:00Z"),
    });
    const { alice, bob, carol, toolId } = await setup();
    await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(1),
      today: day(1),
    });
    await expect(
      bob.mutation(api.loans.request, {
        toolId,
        startDate: day(2),
        endDate: day(2),
        today: day(2),
      }),
    ).rejects.toThrow(failsWith("INVALID", /date looks wrong/));

    // Sending yesterday would make a loan that started today look
    // upcoming: deleting the listing would cancel it, and the borrower
    // could call it off. Refused.
    const started = await carol.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(0),
    });
    await alice.mutation(api.loans.approve, { loanId: started });
    for (const attempt of [
      () => alice.mutation(api.tools.remove, { toolId, today: day(-1) }),
      () =>
        carol.mutation(api.loans.cancel, { loanId: started, today: day(-1) }),
    ]) {
      await expect(attempt()).rejects.toThrow(
        failsWith("INVALID", /date looks wrong/),
      );
    }
  });

  it("accepts yesterday just after midnight UTC, when it is still yesterday out west", async () => {
    // 01:00 UTC: still the evening before in Hawaii and Samoa.
    vi.useFakeTimers({
      toFake: ["Date", "setTimeout", "clearTimeout"],
      now: Date.parse("2026-12-05T01:00:00Z"),
    });
    const { bob, toolId } = await setup();
    await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(-1),
      endDate: day(0),
      today: day(-1),
    });
    // A member behind UTC still can't book a day that has passed for them.
    await expect(
      bob.mutation(api.loans.request, {
        toolId,
        startDate: day(-1),
        endDate: day(0),
        today: day(0),
      }),
    ).rejects.toThrow(failsWith("INVALID", /in the past/));
  });

  it("prevents overlapping approved loans", async () => {
    const { alice, bob, carol, toolId } = await setup();
    const first = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(3),
    });
    const second = await carol.mutation(api.loans.request, {
      toolId,
      startDate: day(3),
      endDate: day(5),
    });
    await alice.mutation(api.loans.approve, { loanId: first });

    // The competing pending request was auto-declined...
    const [carolsRequest] = await loansIn(carol, api.loans.myRequests);
    expect(carolsRequest!._id).toBe(second);
    expect(carolsRequest!.status).toBe("declined");

    // ...and new requests for those dates are rejected.
    await expect(
      carol.mutation(api.loans.request, {
        toolId,
        startDate: day(2),
        endDate: day(2),
      }),
    ).rejects.toThrow(failsWith("CONFLICT", /already booked/));
    // Adjacent dates are fine.
    await carol.mutation(api.loans.request, {
      toolId,
      startDate: day(4),
      endDate: day(5),
    });
  });

  it("flags my pending request so the UI hides the request button", async () => {
    const { bob, carol, toolId } = await setup();
    await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    expect(
      (await bob.query(api.tools.list, { ...firstPage, ...todayArgs })).page[0]!
        .hasPendingRequest,
    ).toBe(true);
    expect(
      (await carol.query(api.tools.list, { ...firstPage, ...todayArgs }))
        .page[0]!.hasPendingRequest,
    ).toBe(false);
    // ...and the server still rejects a second request on its own.
    await expect(
      bob.mutation(api.loans.request, {
        toolId,
        startDate: day(3),
        endDate: day(4),
      }),
    ).rejects.toThrow(failsWith("CONFLICT", /already have a pending request/));
  });

  it("finds my pending request among hundreds of others on the tool", async () => {
    const { t, bob, toolId } = await setup();
    // 250 older requests from Carol, inserted directly to keep the test fast.
    await t.run(async (ctx) => {
      const tool = await ctx.db.get("tools", toolId);
      const carolsId = (await ctx.db.query("users").collect()).find(
        (u) => u.name === "carol",
      )!._id;
      for (let i = 0; i < 250; i++)
        await ctx.db.insert("loans", {
          toolId,
          ownerId: tool!.ownerId,
          borrowerId: carolsId,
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
    await expect(
      bob.mutation(api.loans.request, {
        toolId,
        startDate: day(3),
        endDate: day(4),
      }),
    ).rejects.toThrow(failsWith("CONFLICT", /already have a pending request/));
    expect(
      (await bob.query(api.tools.list, { ...firstPage, ...todayArgs })).page[0]!
        .hasPendingRequest,
    ).toBe(true);
  });

  it("rejects hidden control characters in listings", async () => {
    const { alice } = await setup();
    await expect(
      alice.mutation(api.tools.create, {
        name: "Drill\u202Eevil",
        category: "power_tools",
        condition: "good",
        description: "",
      }),
    ).rejects.toThrow(failsWith("INVALID", /hidden or control characters/));
    // Newlines in descriptions are fine.
    await alice.mutation(api.tools.create, {
      name: "Rake",
      category: "garden",
      condition: "good",
      description: "Line one\nLine two",
    });
  });

  it("validates dates on the server", async () => {
    const { bob, toolId } = await setup();
    const request = (startDate: string, endDate: string) =>
      bob.mutation(api.loans.request, { toolId, startDate, endDate });
    await expect(request(day(-1), day(1))).rejects.toThrow(
      failsWith("INVALID", /past/),
    );
    await expect(request(day(3), day(1))).rejects.toThrow(
      failsWith("INVALID", /on or after/),
    );
    await expect(request(day(0), day(30))).rejects.toThrow(
      failsWith("INVALID", /at most 30/),
    );
    await expect(request(day(366), day(367))).rejects.toThrow(
      failsWith("INVALID", /a year/),
    );
    await expect(request("not-a-date", day(1))).rejects.toThrow(
      failsWith("INVALID", /valid calendar/),
    );
    // Matches the pattern but is not a real date: INVALID, not a server error.
    await expect(request("2026-13-45", day(1))).rejects.toThrow(
      failsWith("INVALID", /valid calendar/),
    );
  });

  it("tells the lender how many requests approving will decline, and why they were declined", async () => {
    const { alice, bob, carol, toolId } = await setup();
    const first = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(3),
    });
    await carol.mutation(api.loans.request, {
      toolId,
      startDate: day(2),
      endDate: day(4),
    });
    const incoming = await loansIn(alice, api.loans.incoming);
    expect(incoming.find((l) => l._id === first)?.overlappingPending).toBe(1);
    expect(await alice.query(api.loans.pendingIncomingCount, todayArgs)).toBe(
      2,
    );

    await alice.mutation(api.loans.approve, { loanId: first });
    const [carols] = await loansIn(carol, api.loans.myRequests);
    expect(carols).toMatchObject({
      status: "declined",
      closedReason: "dates_taken",
    });
    expect(await alice.query(api.loans.pendingIncomingCount, todayArgs)).toBe(
      0,
    );
  });

  it("cancels open loans with a reason when the listing is removed", async () => {
    const { alice, bob, toolId } = await setup();
    await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(5),
      endDate: day(6),
    });
    await alice.mutation(api.tools.remove, { toolId });
    const [loan] = await loansIn(bob, api.loans.myRequests);
    expect(loan).toMatchObject({
      status: "cancelled",
      closedReason: "listing_removed",
    });
  });

  it("marks pending requests whose dates passed as expired, and refuses to approve them", async () => {
    const { t, alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(0),
    });
    await t.run((ctx) =>
      ctx.db.patch(loanId, { startDate: day(-3), endDate: day(-2) }),
    );
    const [loan] = await loansIn(alice, api.loans.incoming);
    expect(loan!.isExpired).toBe(true);
    expect(await alice.query(api.loans.pendingIncomingCount, todayArgs)).toBe(
      0,
    );
    await expect(alice.mutation(api.loans.approve, { loanId })).rejects.toThrow(
      failsWith("INVALID", /already passed/),
    );
  });

  it("an expired pending request doesn't block asking again", async () => {
    const { t, bob, toolId } = await setup();
    const stale = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(0),
    });
    await t.run((ctx) =>
      ctx.db.patch(stale, { startDate: day(-3), endDate: day(-2) }),
    );
    // The UI offers the request button again...
    expect(
      (await bob.query(api.tools.list, { ...firstPage, ...todayArgs })).page[0]!
        .hasPendingRequest,
    ).toBe(false);
    // ...and the server accepts a fresh request.
    const fresh = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    expect(fresh).not.toBe(stale);
  });

  it("limits how many requests one person can send per hour", async () => {
    const { t, bob } = await setup();
    const owner = t.withIdentity({
      subject: "dana",
      name: "Dana",
      email: "dana@example.com",
    });
    const ownerId = await owner.mutation(api.users.store, {});
    // Eleven different tools, so the one-pending-request-per-tool rule doesn't
    // apply. Inserted directly: the listing rate limit isn't what's tested.
    const tools = await t.run(async (ctx) => {
      const ids = [];
      for (let i = 0; i < 11; i++) {
        ids.push(
          await ctx.db.insert("tools", {
            ownerId,
            name: `Tool ${i}`,
            category: "other",
            condition: "good",
            description: "",
          }),
        );
      }
      return ids;
    });
    for (const toolId of tools.slice(0, 10)) {
      await bob.mutation(api.loans.request, {
        toolId,
        startDate: day(1),
        endDate: day(1),
      });
    }
    await expect(
      bob.mutation(api.loans.request, {
        toolId: tools[10]!,
        startDate: day(1),
        endDate: day(1),
      }),
    ).rejects.toThrow(
      expect.objectContaining({
        data: expect.objectContaining({ code: "RATE_LIMITED" }),
      }),
    );
  });
});

describe("the lender cancelling an upcoming loan", () => {
  async function approved(startOffset: number) {
    const s = await setup();
    const loanId = await s.bob.mutation(api.loans.request, {
      toolId: s.toolId,
      startDate: day(startOffset),
      endDate: day(startOffset + 1),
    });
    await s.alice.mutation(api.loans.approve, { loanId });
    return { ...s, loanId };
  }

  it("closes it with a reason the borrower sees, and emails them", async () => {
    const { t, alice, bob, loanId } = await approved(3);
    const [before] = await loansIn(alice, api.loans.incoming);
    expect(before?.withdrawable).toBe(true);

    await alice.mutation(api.loans.withdraw, { loanId });
    const [loan] = await loansIn(bob, api.loans.myRequests);
    expect(loan).toMatchObject({
      status: "cancelled",
      closedReason: "withdrawn",
    });
    const queued = await t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).map(
        (f) => (f.args[0] as { event: string }).event,
      ),
    );
    expect(queued).toContain("loan.withdrawn");
    const log = await t.run((ctx) => ctx.db.query("activityLog").collect());
    expect(log.map((e) => e.type)).toContain("loan_withdrawn");
  });

  it("is refused once the loan has started, and to anyone but the lender", async () => {
    const { bob, carol, admin, loanId } = await approved(3);
    for (const who of [bob, carol, admin]) {
      await expect(
        who.mutation(api.loans.withdraw, { loanId }),
      ).rejects.toThrow(failsWith("FORBIDDEN", /not allowed/));
    }
    const started = await approved(0);
    const [loan] = await loansIn(started.alice, api.loans.incoming);
    expect(loan?.withdrawable).toBe(false);
    await expect(
      started.alice.mutation(api.loans.withdraw, { loanId: started.loanId }),
    ).rejects.toThrow(failsWith("CONFLICT", /already started/));
    // A pending request is declined, not withdrawn.
    const { alice: a, bob: b, toolId } = await setup();
    const pending = await b.mutation(api.loans.request, {
      toolId,
      startDate: day(2),
      endDate: day(3),
    });
    await expect(
      a.mutation(api.loans.withdraw, { loanId: pending }),
    ).rejects.toThrow(failsWith("CONFLICT", /pending/));
  });
});

describe("searching All tools by name", () => {
  it("finds active listings by name, within a category if one is picked", async () => {
    const { alice, bob } = await setup(); // Alice already lists a drill
    const add = (name: string, category: "garden" | "power_tools") =>
      alice.mutation(api.tools.create, {
        name,
        category,
        condition: "good",
        description: "",
      });
    await add("Hedge trimmer", "garden");
    const removed = await add("Hedge shears", "garden");
    await alice.mutation(api.tools.remove, { toolId: removed });
    await add("Impact drill", "power_tools");

    const names = async (search: string, category?: "garden") =>
      (
        await bob.query(api.tools.list, {
          ...firstPage,
          ...todayArgs,
          search,
          category,
        })
      ).page.map((t) => t.name);
    expect(await names("hedge")).toEqual(["Hedge trimmer"]);
    expect((await names("drill")).sort()).toEqual([
      "Cordless drill",
      "Impact drill",
    ]);
    expect(await names("drill", "garden")).toEqual([]);
    // Blank search: the normal newest-first list.
    expect(await names("  ")).toHaveLength(3);
  });
});

describe("marking an upcoming loan returned", () => {
  it("is refused, pointing the lender (not an admin) to cancelling", async () => {
    const { alice, bob, admin, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(3),
      endDate: day(4),
    });
    await alice.mutation(api.loans.approve, { loanId });
    await expect(
      alice.mutation(api.loans.markReturned, { loanId }),
    ).rejects.toThrow(failsWith("INVALID", /Cancel it instead/));
    await expect(
      admin.mutation(api.loans.markReturned, { loanId }),
    ).rejects.toThrow(failsWith("INVALID", /can't be marked returned/));
  });
});

describe("contact details", () => {
  it("are shared between the two sides only while the loan is approved", async () => {
    const { alice, bob, carol, admin, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(1),
    });
    // A request shares nothing yet.
    expect((await loansIn(alice, api.loans.incoming))[0]?.contact).toBe(
      undefined,
    );
    await alice.mutation(api.loans.approve, { loanId });
    expect((await loansIn(alice, api.loans.incoming))[0]?.contact).toEqual({
      email: "bob@example.com",
    });
    expect((await loansIn(bob, api.loans.myRequests))[0]?.contact).toEqual({
      email: "alice@example.com",
    });
    // Nobody else gets them: not a third member, not the admin loan list.
    expect(await loansIn(carol, api.loans.myRequests)).toEqual([]);
    const { page } = await admin.query(api.admin.loans, {
      ...firstPage,
      ...todayArgs,
    });
    expect(page.find((l) => l._id === loanId)?.contact).toBe(undefined);

    await alice.mutation(api.loans.markReturned, { loanId });
    const [returned] = await loansIn(bob, api.loans.myRequests);
    expect(returned?.contact).toBe(undefined);
  });
});

describe("emails to the lender", () => {
  type Ctx = Awaited<ReturnType<typeof setup>>["t"];
  /** The loan events scheduled to be emailed so far (never run here). */
  const queuedEmails = (t: Ctx) =>
    t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).map(
        (f) => (f.args[0] as { event: string }).event,
      ),
    );

  it("emails one lender at most 10 new requests an hour, from everyone", async () => {
    // Throwaway accounts each have their own borrower limit, so the lender's
    // inbox needs one of its own.
    const { t, toolId } = await setup();
    const loanIds = [];
    for (let i = 0; i < 11; i++) {
      const borrower = t.withIdentity({
        subject: `throwaway${i}`,
        name: `T${i}`,
        email: `t${i}@example.com`,
      });
      await borrower.mutation(api.users.store, {});
      loanIds.push(
        await borrower.mutation(api.loans.request, {
          toolId,
          startDate: day(1),
          endDate: day(1),
        }),
      );
    }
    // Every request exists (Alice sees them under Incoming)...
    expect(new Set(loanIds).size).toBe(11);
    // ...but only the first 10 were emailed.
    expect(await queuedEmails(t)).toEqual(
      Array<string>(10).fill("loan.requested"),
    );
  });

  it("doesn't email the lender about a request withdrawn within 15 minutes", async () => {
    const { t, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(1),
    });
    await bob.mutation(api.loans.cancel, { loanId });
    expect(await queuedEmails(t)).toEqual(["loan.requested"]);
  });

  it("emails a later cancellation, if the lender was emailed about the request", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const { t, bob, toolId } = await setup();
    const request = () =>
      bob.mutation(api.loans.request, {
        toolId,
        startDate: day(1),
        endDate: day(1),
      });
    const emailed = await request();
    await t.run(async (ctx) => {
      await ctx.db.insert("automationEvents", {
        loanId: emailed,
        kind: "request_notification",
        status: "sent",
        idempotencyKey: `notify:${emailed}:loan.requested`,
        attempts: 1,
        updatedAt: Date.now(),
      });
    });
    vi.setSystemTime(Date.now() + 16 * 60_000);
    await bob.mutation(api.loans.cancel, { loanId: emailed });
    expect(await queuedEmails(t)).toEqual(["loan.requested", "loan.cancelled"]);

    // The request email never went out (n8n down, or the lender's hourly
    // cap): a cancellation would be news of a request they never heard of.
    const notEmailed = await request();
    vi.setSystemTime(Date.now() + 16 * 60_000);
    await bob.mutation(api.loans.cancel, { loanId: notEmailed });
    expect(await queuedEmails(t)).toEqual([
      "loan.requested",
      "loan.cancelled",
      "loan.requested",
    ]);
  });

  it("always emails the lender when an approved loan is cancelled", async () => {
    const { t, alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(2),
      endDate: day(3),
    });
    await alice.mutation(api.loans.approve, { loanId });
    await bob.mutation(api.loans.cancel, { loanId });
    expect(await queuedEmails(t)).toEqual([
      "loan.requested",
      "loan.approved",
      "loan.cancelled",
    ]);
  });
});

describe("a linked loan (?loan= from an email)", () => {
  it("is shown to each party in their own list", async () => {
    const { alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    const args = { ...todayArgs, loanId };
    expect(
      await alice.query(api.loans.linked, { ...args, side: "lender" }),
    ).toMatchObject({ _id: loanId, status: "pending" });
    expect(
      await bob.query(api.loans.linked, { ...args, side: "borrower" }),
    ).toMatchObject({ _id: loanId });
  });

  it("is null for the wrong side, anyone else, an admin, or a bad ID", async () => {
    const { t, alice, bob, carol, admin, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    const linked = (
      caller: typeof alice,
      side: "lender" | "borrower",
      id: string = loanId,
    ) => caller.query(api.loans.linked, { ...todayArgs, loanId: id, side });

    expect(await linked(alice, "borrower")).toBeNull();
    expect(await linked(bob, "lender")).toBeNull();
    expect(await linked(carol, "lender")).toBeNull();
    expect(await linked(carol, "borrower")).toBeNull();
    expect(await linked(admin, "lender")).toBeNull();
    // Not an ID, and an ID from another table: no error, just nothing.
    expect(await linked(alice, "lender", "not-an-id")).toBeNull();
    expect(await linked(alice, "lender", toolId)).toBeNull();

    await expect(
      t.query(api.loans.linked, { ...todayArgs, loanId, side: "lender" }),
    ).rejects.toThrow(failsWith("UNAUTHENTICATED", /sign in/));
  });
});
