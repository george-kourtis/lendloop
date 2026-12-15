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
 * Integration tests: real Convex functions, in-memory database.
 * They prove access control is enforced on the server, whatever the UI does.
 */

// Scheduled notifications are queued but never run in these tests.
beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => vi.useRealTimers());

const forbidden = expect.objectContaining({
  data: expect.objectContaining({ code: "FORBIDDEN" }),
});

describe("listings", () => {
  it("signed-out users only see name and category", async () => {
    const { t, toolId } = await setup();
    const tools = (
      await t.query(api.tools.listPublic, { ...firstPage, ...todayArgs })
    ).page;
    expect(tools).toEqual([
      { _id: toolId, name: "Cordless drill", category: "power_tools" },
    ]);
    expect(Object.keys(tools[0]!).sort()).toEqual(["_id", "category", "name"]);
  });

  it("the public list leaves out tools on loan today", async () => {
    const { t, alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(1),
    });
    // A pending request doesn't hide it; an approved loan covering today does.
    expect(
      (await t.query(api.tools.listPublic, { ...firstPage, ...todayArgs }))
        .page,
    ).toHaveLength(1);
    await alice.mutation(api.loans.approve, { loanId });
    expect(
      (await t.query(api.tools.listPublic, { ...firstPage, ...todayArgs }))
        .page,
    ).toHaveLength(0);
  });

  it("signed-out users cannot call protected queries or mutations", async () => {
    const { t, toolId } = await setup();
    await expect(
      t.query(api.tools.list, { ...firstPage, ...todayArgs }),
    ).rejects.toThrow(failsWith("UNAUTHENTICATED", /sign in/i));
    await expect(t.mutation(api.tools.remove, { toolId })).rejects.toThrow(
      failsWith("UNAUTHENTICATED", /sign in/i),
    );
  });

  it("a user cannot edit or remove someone else's listing", async () => {
    const { bob, toolId } = await setup();
    await expect(
      bob.mutation(api.tools.update, {
        toolId,
        name: "Mine now",
        category: "garden",
        condition: "worn",
        description: "",
      }),
    ).rejects.toThrow(forbidden);
    await expect(bob.mutation(api.tools.remove, { toolId })).rejects.toThrow(
      forbidden,
    );
  });

  it("an admin can remove any listing", async () => {
    const { admin, t, toolId } = await setup();
    await admin.mutation(api.tools.remove, { toolId });
    expect(
      (await t.query(api.tools.listPublic, { ...firstPage, ...todayArgs }))
        .page,
    ).toHaveLength(0);
  });

  it("other users never see the owner's email", async () => {
    const { bob } = await setup();
    const [tool] = (
      await bob.query(api.tools.list, { ...firstPage, ...todayArgs })
    ).page;
    expect(JSON.stringify(tool)).not.toContain("alice@example.com");
  });
});

describe("loans", () => {
  it("only the tool owner can approve or decline; an admin may also mark returned", async () => {
    const { alice, bob, carol, admin, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(2),
    });
    for (const caller of [bob, carol, admin]) {
      await expect(
        caller.mutation(api.loans.approve, { loanId }),
      ).rejects.toThrow(forbidden);
      await expect(
        caller.mutation(api.loans.decline, { loanId }),
      ).rejects.toThrow(forbidden);
    }
    await alice.mutation(api.loans.approve, { loanId });
    for (const caller of [bob, carol]) {
      await expect(
        caller.mutation(api.loans.markReturned, { loanId }),
      ).rejects.toThrow(forbidden);
    }
    await alice.mutation(api.loans.markReturned, { loanId });
  });

  it("an admin marking a loan returned is logged as an admin action", async () => {
    const { t, alice, bob, admin, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(2),
    });
    await alice.mutation(api.loans.approve, { loanId });
    await admin.mutation(api.loans.markReturned, { loanId });
    const { loan, entry, aliceId } = await t.run(async (ctx) => ({
      loan: await ctx.db.get("loans", loanId),
      entry: await ctx.db
        .query("activityLog")
        .withIndex("by_key", (q) => q.eq("key", `loan_closed:${loanId}`))
        .first(),
      aliceId: (await ctx.db.get("tools", toolId))?.ownerId,
    }));
    expect(loan).toMatchObject({ status: "returned" });
    expect(loan!.returnedBy).toBeDefined();
    expect(loan!.returnedBy).not.toBe(aliceId);
    expect(entry).toMatchObject({
      type: "loan_returned",
      actor: "admin",
      actorId: loan!.returnedBy,
      subjectId: aliceId,
    });
  });

  it("only the borrower can cancel a pending request", async () => {
    const { alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    await expect(alice.mutation(api.loans.cancel, { loanId })).rejects.toThrow(
      forbidden,
    );
    await bob.mutation(api.loans.cancel, { loanId });
  });

  it("an owner cannot borrow their own tool", async () => {
    const { alice, toolId } = await setup();
    await expect(
      alice.mutation(api.loans.request, {
        toolId,
        startDate: day(1),
        endDate: day(2),
      }),
    ).rejects.toThrow(forbidden);
  });

  it("users only see their own requests; only admins see all loans", async () => {
    const { alice, bob, carol, admin, toolId } = await setup();
    await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });

    expect(await loansIn(bob, api.loans.myRequests)).toHaveLength(1);
    expect(await loansIn(alice, api.loans.incoming)).toHaveLength(1);
    expect(await loansIn(carol, api.loans.myRequests)).toHaveLength(0);
    expect(await loansIn(carol, api.loans.incoming)).toHaveLength(0);

    await expect(
      carol.query(api.admin.loans, { ...firstPage, ...todayArgs }),
    ).rejects.toThrow(forbidden);
    expect(
      (await admin.query(api.admin.loans, { ...firstPage, ...todayArgs })).page,
    ).toHaveLength(1);
  });
});

describe("admin", () => {
  it("only admins can list all members", async () => {
    const { bob, admin } = await setup();
    await expect(bob.query(api.admin.members, firstPage)).rejects.toThrow(
      forbidden,
    );
    expect((await admin.query(api.admin.members, firstPage)).page).toHaveLength(
      4,
    );
  });

  it("only admins can mark a Trusted Lender", async () => {
    const { alice, bob, admin } = await setup();
    const aliceId = (await alice.query(api.users.me, {}))!._id;

    await expect(
      bob.mutation(api.users.setTrustedLender, {
        userId: aliceId,
        trusted: true,
      }),
    ).rejects.toThrow(forbidden);

    await admin.mutation(api.users.setTrustedLender, {
      userId: aliceId,
      trusted: true,
    });
    const [tool] = (
      await bob.query(api.tools.list, { ...firstPage, ...todayArgs })
    ).page;
    expect(tool!.owner.isTrustedLender).toBe(true);
  });

  it("a forged role value in the token is treated as a regular user", async () => {
    const { t } = await setup();
    const sneaky = t.withIdentity({
      subject: "eve",
      name: "eve",
      role: "Admin ",
    });
    await sneaky.mutation(api.users.store, {});
    await expect(
      sneaky.query(api.admin.loans, { ...firstPage, ...todayArgs }),
    ).rejects.toThrow(forbidden);
  });
});
