import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import {
  day,
  firstPage,
  newTest,
  seedNeighbours as setup,
  todayArgs,
} from "./setup";

/**
 * The admin back office (convex/admin.ts): admin-only lists with search,
 * sort and filters, running totals, and the activity log with its backfill.
 */

beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => vi.useRealTimers());

const forbidden = expect.objectContaining({
  data: expect.objectContaining({ code: "FORBIDDEN" }),
});

describe("admin access", () => {
  it("every admin query rejects regular members", async () => {
    const { bob, admin } = await setup();
    const lists = [
      [api.admin.members, firstPage],
      [api.admin.listings, { ...firstPage, ...todayArgs }],
      [api.admin.loans, { ...firstPage, ...todayArgs }],
      [api.admin.activity, firstPage],
    ] as const;
    for (const [fn, args] of lists) {
      await expect(bob.query(fn, args)).rejects.toThrow(forbidden);
      await expect(admin.query(fn, args)).resolves.toBeDefined();
    }
    await expect(bob.query(api.admin.counts, {})).rejects.toThrow(forbidden);
  });
});

describe("counts", () => {
  it("track members, listings, loans and log entries as they change", async () => {
    const { alice, bob, admin, toolId } = await setup();
    expect(await admin.query(api.admin.counts, {})).toEqual({
      users: 4,
      trustedLenders: 0,
      tools: 1,
      toolsActive: 1,
      loans: 0,
      activity: 1, // the drill being listed
    });

    await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    const aliceId = (await alice.query(api.users.me, {}))!._id;
    await admin.mutation(api.users.setTrustedLender, {
      userId: aliceId,
      trusted: true,
    });
    // Setting the same value again changes nothing and logs nothing.
    await admin.mutation(api.users.setTrustedLender, {
      userId: aliceId,
      trusted: true,
    });
    await admin.mutation(api.tools.remove, { toolId });

    expect(await admin.query(api.admin.counts, {})).toEqual({
      users: 4,
      trustedLenders: 1,
      tools: 1,
      toolsActive: 0,
      loans: 1,
      // listed, requested, badge, removed, and the request closed with it
      activity: 5,
    });
  });
});

describe("members", () => {
  it("finds members by name, email or exact ID, and filters Trusted Lenders", async () => {
    const { alice, admin } = await setup();
    const aliceId = (await alice.query(api.users.me, {}))!._id;
    const names = async (args: Record<string, unknown>) =>
      (
        await admin.query(api.admin.members, { ...firstPage, ...args })
      ).page.map((u) => u.name);

    expect(await names({ search: "carol" })).toEqual(["carol"]);
    expect(await names({ search: "bob@example.com" })).toContain("bob");
    expect(await names({ search: aliceId })).toEqual(["alice"]);
    expect(await names({ sort: "name" })).toEqual([
      "admin",
      "alice",
      "bob",
      "carol",
    ]);

    expect(await names({ trustedOnly: true })).toEqual([]);
    await admin.mutation(api.users.setTrustedLender, {
      userId: aliceId,
      trusted: true,
    });
    expect(await names({ trustedOnly: true })).toEqual(["alice"]);
  });
});

describe("listings", () => {
  it("finds a listing by exact ID whatever its status", async () => {
    const { admin, toolId } = await setup();
    await admin.mutation(api.tools.remove, { toolId });
    const byId = await admin.query(api.admin.listings, {
      ...todayArgs,
      ...firstPage,
      search: toolId,
    });
    expect(byId.page.map((t) => t._id)).toEqual([toolId]);
    expect(byId.page[0]!.removedBy).toEqual({ name: "admin", isAdmin: true });

    const active = await admin.query(api.admin.listings, {
      ...firstPage,
      ...todayArgs,
    });
    expect(active.page).toHaveLength(0);
    const removed = await admin.query(api.admin.listings, {
      ...todayArgs,
      ...firstPage,
      status: "removed",
    });
    expect(removed.page.map((t) => t._id)).toEqual([toolId]);
  });

  it("finds listings by name and by the owner's member ID", async () => {
    const { alice, admin, toolId } = await setup();
    const aliceId = (await alice.query(api.users.me, {}))!._id;
    for (const search of ["drill", aliceId]) {
      const r = await admin.query(api.admin.listings, {
        ...todayArgs,
        ...firstPage,
        search,
      });
      expect(r.page.map((t) => t._id)).toEqual([toolId]);
    }
  });

  it("filters one member's listings by status", async () => {
    const { alice, admin, toolId } = await setup();
    const aliceId = (await alice.query(api.users.me, {}))!._id;
    const sander = await alice.mutation(api.tools.create, {
      name: "Sander",
      category: "power_tools",
      condition: "good",
      description: "",
    });
    await alice.mutation(api.tools.remove, { toolId });
    const ids = async (status: "active" | "removed" | "all") =>
      (
        await admin.query(api.admin.listings, {
          ...firstPage,
          ...todayArgs,
          search: aliceId,
          status,
        })
      ).page.map((t) => t._id);

    expect(await ids("active")).toEqual([sander]);
    expect(await ids("removed")).toEqual([toolId]);
    expect(await ids("all")).toEqual([sander, toolId]);
  });

  it("rejects a malformed date", async () => {
    const { admin } = await setup();
    await expect(
      admin.query(api.admin.listings, { ...firstPage, today: "tomorrow" }),
    ).rejects.toThrow("Invalid date.");
  });
});

describe("loans", () => {
  it("finds a loan by its ID, or all loans of a listing by the listing ID", async () => {
    const { bob, carol, admin, toolId } = await setup();
    const first = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    const second = await carol.mutation(api.loans.request, {
      toolId,
      startDate: day(5),
      endDate: day(6),
    });
    const ids = async (args: Record<string, unknown>) =>
      (
        await admin.query(api.admin.loans, {
          ...firstPage,
          ...todayArgs,
          ...args,
        })
      ).page.map((l) => l._id);

    expect(await ids({ search: first })).toEqual([first]);
    expect(await ids({ search: toolId })).toEqual([second, first]);
    expect(await ids({ search: "not an id" })).toEqual([]);
    expect(await ids({ sort: "start_asc" })).toEqual([first, second]);
    expect(await ids({ status: "approved" })).toEqual([]);
  });
});

describe("activity log", () => {
  it("logs decisions with who made them, and system auto-declines", async () => {
    const { alice, bob, carol, admin, toolId } = await setup();
    const approved = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(3),
    });
    const clashing = await carol.mutation(api.loans.request, {
      toolId,
      startDate: day(2),
      endDate: day(4),
    });
    await alice.mutation(api.loans.approve, { loanId: approved });

    const log = (
      await admin.query(api.admin.activity, {
        ...firstPage,
        category: "loans",
      })
    ).page;
    const byLoan = Object.fromEntries(
      log.filter((e) => e.type !== "loan_requested").map((e) => [e.loanId, e]),
    );
    expect(byLoan[approved]).toMatchObject({
      type: "loan_approved",
      actor: { kind: "user", name: "alice" },
      tool: { _id: toolId, name: "Cordless drill" },
    });
    expect(byLoan[clashing]).toMatchObject({
      type: "loan_auto_declined",
      actor: { kind: "system", name: "System" },
    });

    // Searching by loan ID shows only that loan's history.
    const one = await admin.query(api.admin.activity, {
      ...firstPage,
      search: clashing,
    });
    expect(one.page.map((e) => e.type).sort()).toEqual([
      "loan_auto_declined",
      "loan_requested",
    ]);
  });

  it("logs requests, cancellations, returns and listing removals", async () => {
    // Regression: these changed a loan's status without a log entry.
    const { t, alice, bob, carol, admin, toolId } = await setup();
    const returned = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(1),
    });
    await alice.mutation(api.loans.approve, { loanId: returned });
    await alice.mutation(api.loans.markReturned, { loanId: returned });
    const cancelled = await carol.mutation(api.loans.request, {
      toolId,
      startDate: day(5),
      endDate: day(6),
    });
    await carol.mutation(api.loans.cancel, { loanId: cancelled });
    const closed = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(8),
      endDate: day(9),
    });
    await alice.mutation(api.tools.remove, { toolId });

    const history = async (loanId: Id<"loans">) =>
      (
        await admin.query(api.admin.activity, { ...firstPage, search: loanId })
      ).page
        .map((e) => `${e.type} by ${e.actor.name}`)
        .sort();
    expect(await history(returned)).toEqual([
      "loan_approved by alice",
      "loan_requested by bob",
      "loan_returned by alice",
    ]);
    expect(await history(cancelled)).toEqual([
      "loan_cancelled by carol",
      "loan_requested by carol",
    ]);
    expect(await history(closed)).toEqual([
      "loan_listing_removed by System",
      "loan_requested by bob",
    ]);

    // The backfill writes the same keys, so it adds no second loan entry.
    const loanEntries = () =>
      t.run(
        async (ctx) =>
          (await ctx.db.query("activityLog").collect()).filter(
            (e) => e.category === "loans",
          ).length,
      );
    const before = await loanEntries();
    await t.mutation(internal.admin.backfill, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await loanEntries()).toBe(before);
  });

  it("an admin removal names the admin and the owner", async () => {
    const { admin, toolId } = await setup();
    await admin.mutation(api.tools.remove, { toolId });
    const [entry] = (
      await admin.query(api.admin.activity, { ...firstPage, category: "admin" })
    ).page;
    expect(entry).toMatchObject({
      type: "listing_removed",
      actor: { kind: "admin", name: "admin" },
      subject: { name: "alice" },
    });
  });

  it("logs automation runs once they finish, as Automation", async () => {
    const { t, bob, admin, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    const record = (status: "queued" | "sent") =>
      t.mutation(internal.automation.recordEvent, {
        loanId,
        kind: "request_notification",
        idempotencyKey: `notify:${loanId}:loan.requested`,
        status,
        attempts: 1,
      });
    await record("queued");
    await record("sent");
    await record("sent"); // duplicate report

    const log = (
      await admin.query(api.admin.activity, {
        ...firstPage,
        category: "automation",
      })
    ).page;
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      type: "automation_sent",
      actor: { kind: "automation", name: "Automation" },
      detail: "loan.requested",
    });
  });
});

describe("backfill", () => {
  it("credits a return to whoever marked it: the lender or an admin", async () => {
    const { t, alice, bob, carol, admin, toolId } = await setup();
    const byAdmin = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(0),
    });
    await alice.mutation(api.loans.approve, { loanId: byAdmin });
    await admin.mutation(api.loans.markReturned, { loanId: byAdmin });
    const byOwner = await carol.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(1),
    });
    await alice.mutation(api.loans.approve, { loanId: byOwner });
    await t.run((ctx) =>
      ctx.db.patch(byOwner, { startDate: day(0), endDate: day(0) }),
    );
    await alice.mutation(api.loans.markReturned, { loanId: byOwner });
    // Lose the log, then rebuild it from the rows.
    await t.run(async (ctx) => {
      for (const e of await ctx.db.query("activityLog").collect())
        await ctx.db.delete(e._id);
    });
    await t.mutation(internal.admin.backfill, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const returned = async (loanId: Id<"loans">) =>
      (
        await admin.query(api.admin.activity, { ...firstPage, search: loanId })
      ).page.find((e) => e.type === "loan_returned");
    expect(await returned(byAdmin)).toMatchObject({
      actor: { kind: "admin", name: "admin" },
      subject: { name: "alice" },
    });
    expect(await returned(byOwner)).toMatchObject({
      actor: { name: "alice" },
    });
  });

  it("builds history and counters from existing rows, and is safe to re-run", async () => {
    const t = newTest();
    const ids = await t.run(async (ctx) => {
      const user = (name: string) =>
        ctx.db.insert("users", {
          tokenIdentifier: name,
          name,
          email: `${name}@example.com`,
          isTrustedLender: name === "owner",
        });
      const owner = await user("owner");
      const borrower = await user("borrower");
      const mod = await user("mod");
      const tool = (name: string, removedBy?: Id<"users">) =>
        ctx.db.insert("tools", {
          ownerId: owner,
          name,
          category: "garden",
          condition: "good",
          description: "",
          ...(removedBy && { removedAt: Date.now(), removedBy }),
        });
      const kept = await tool("Rake");
      const removedByAdmin = await tool("Hoe", mod);
      await tool("Spade", owner);
      const loan = (
        status: "approved" | "declined" | "cancelled" | "pending" | "returned",
        closedReason?: "expired" | "listing_removed",
      ) =>
        ctx.db.insert("loans", {
          toolId: kept,
          ownerId: owner,
          borrowerId: borrower,
          startDate: day(1),
          endDate: day(2),
          status,
          closedReason,
          ...(status !== "pending" && { decidedAt: Date.now() }),
          ...(status === "returned" && { returnedAt: Date.now() }),
        });
      const approved = await loan("approved");
      await loan("declined");
      await loan("cancelled", "expired");
      await loan("cancelled", "listing_removed");
      await loan("cancelled"); // the borrower withdrew
      await loan("returned");
      await loan("pending");
      return { owner, mod, removedByAdmin, approved };
    });

    const run = async () => {
      await t.mutation(internal.admin.backfill, {});
      await t.finishAllScheduledFunctions(vi.runAllTimers);
    };
    const snapshot = () =>
      t.run(async (ctx) => ({
        log: (await ctx.db.query("activityLog").collect())
          .map((e) => e.type)
          .sort(),
        counters: Object.fromEntries(
          (await ctx.db.query("counters").collect()).map((c) => [
            c.name,
            c.value,
          ]),
        ),
        searchText: (await ctx.db.get(ids.owner))!.searchText,
      }));

    await run();
    const first = await snapshot();
    expect(first.log).toEqual(
      [
        "listing_created",
        "listing_created",
        "listing_created",
        "listing_removed",
        "listing_deleted",
        "loan_approved",
        "loan_approved", // the returned loan was approved first
        "loan_declined",
        "loan_expired",
        "loan_listing_removed",
        "loan_cancelled",
        "loan_returned",
        ...Array<string>(7).fill("loan_requested"),
      ].sort(),
    );
    expect(first.counters).toEqual({
      users: 3,
      trustedLenders: 1,
      tools: 3,
      toolsActive: 1,
      loans: 7,
      activity: 19,
    });
    expect(first.searchText).toBe("owner owner@example.com");

    await run();
    expect(await snapshot()).toEqual(first);

    const removal = await t.run((ctx) =>
      ctx.db
        .query("activityLog")
        .withIndex("by_key", (q) =>
          q.eq("key", `listing_removed:${ids.removedByAdmin}`),
        )
        .unique(),
    );
    expect(removal).toMatchObject({
      actor: "admin",
      actorId: ids.mod,
      subjectId: ids.owner,
    });
  });
});
