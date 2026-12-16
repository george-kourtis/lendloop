import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import {
  day,
  failsWith,
  firstPage,
  seedNeighbours as setup,
  todayArgs,
  loansIn,
} from "./setup";

/**
 * Edge cases of the loan lifecycle and the views built on it that the other
 * files don't pin down: availability over time, repeated or out-of-order
 * actions, listing validation, the public list's privacy and the activity
 * shown on each loan card.
 */

beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => vi.useRealTimers());

const code = (c: string) =>
  expect.objectContaining({ data: expect.objectContaining({ code: c }) });

describe("availability", () => {
  it("is derived from approved loans and today's date", async () => {
    const { alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    await alice.mutation(api.loans.approve, { loanId });

    const drill = async (today: string) =>
      (await bob.query(api.tools.list, { ...firstPage, today })).page.find(
        (t) => t._id === toolId,
      );

    // Booked for tomorrow: still available today, with the booking shown.
    expect(await drill(day(0))).toMatchObject({
      availability: "available",
      bookings: [{ startDate: day(1), endDate: day(2) }],
    });
    // The same loan, seen from tomorrow: on loan.
    expect((await drill(day(1)))?.availability).toBe("on_loan");
    // Past its end date and not returned: overdue, so still on loan.
    expect((await drill(day(5)))?.availability).toBe("on_loan");
  });

  it("is available again once the loan is returned", async () => {
    const { alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(1),
    });
    await alice.mutation(api.loans.approve, { loanId });
    expect(
      (await alice.query(api.tools.mine, todayArgs))[0]?.availability,
    ).toBe("on_loan");

    await alice.mutation(api.loans.markReturned, { loanId });
    expect((await alice.query(api.tools.mine, todayArgs))[0]).toMatchObject({
      availability: "available",
      bookings: [],
    });
  });

  it("hides tools on loan from the public list but not tools booked later", async () => {
    const { alice, bob, carol, toolId } = await setup();
    const saw = await carol.mutation(api.tools.create, {
      name: "Hand saw",
      category: "hand_tools",
      condition: "fair",
      description: "",
    });
    const later = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(3),
      endDate: day(4),
    });
    await alice.mutation(api.loans.approve, { loanId: later });
    const now = await bob.mutation(api.loans.request, {
      toolId: saw,
      startDate: day(0),
      endDate: day(1),
    });
    await carol.mutation(api.loans.approve, { loanId: now });

    const { page } = await bob.query(api.tools.listPublic, {
      ...firstPage,
      ...todayArgs,
    });
    expect(page.map((t) => t._id)).toEqual([toolId]);
  });
});

describe("public tool list", () => {
  it("returns nothing about the owner or the listing beyond name and category", async () => {
    const { t, toolId } = await setup();
    const { page } = await t.query(api.tools.listPublic, {
      ...firstPage,
      ...todayArgs,
    });
    expect(page).toEqual([
      { _id: toolId, name: "Cordless drill", category: "power_tools" },
    ]);
    const text = JSON.stringify(page);
    for (const secret of ["alice", "@example.com", "18V", "good"])
      expect(text).not.toContain(secret);
  });

  it("rejects a malformed date", async () => {
    const { t } = await setup();
    for (const today of ["not-a-date", "2026-02-30", "20261210"])
      await expect(
        t.query(api.tools.listPublic, { ...firstPage, today }),
      ).rejects.toThrow(code("INVALID"));
  });
});

describe("repeated and out-of-order actions", () => {
  it("can't approve the same request twice", async () => {
    const { alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(2),
      endDate: day(3),
    });
    await alice.mutation(api.loans.approve, { loanId });
    await expect(alice.mutation(api.loans.approve, { loanId })).rejects.toThrow(
      code("CONFLICT"),
    );
  });

  it("can only mark an approved loan returned, once", async () => {
    const { alice, bob, carol, toolId } = await setup();
    const pending = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(0),
    });
    await expect(
      alice.mutation(api.loans.markReturned, { loanId: pending }),
    ).rejects.toThrow(code("CONFLICT"));

    const declined = await carol.mutation(api.loans.request, {
      toolId,
      startDate: day(5),
      endDate: day(6),
    });
    await alice.mutation(api.loans.decline, { loanId: declined });
    await expect(
      alice.mutation(api.loans.markReturned, { loanId: declined }),
    ).rejects.toThrow(code("CONFLICT"));

    await alice.mutation(api.loans.approve, { loanId: pending });
    await alice.mutation(api.loans.markReturned, { loanId: pending });
    await expect(
      alice.mutation(api.loans.markReturned, { loanId: pending }),
    ).rejects.toThrow(code("CONFLICT"));
  });

  it("can't approve a request after its listing was removed", async () => {
    const { alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(2),
      endDate: day(3),
    });
    await alice.mutation(api.tools.remove, { toolId });
    await expect(alice.mutation(api.loans.approve, { loanId })).rejects.toThrow(
      code("CONFLICT"),
    );
    const [loan] = await loansIn(bob, api.loans.myRequests);
    expect(loan?.status).toBe("cancelled");
  });

  it("approving declines only the requests whose dates overlap", async () => {
    const { alice, bob, carol, toolId } = await setup();
    const approved = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(2),
      endDate: day(4),
    });
    const overlapping = await carol.mutation(api.loans.request, {
      toolId,
      startDate: day(4),
      endDate: day(5),
    });
    await alice.mutation(api.loans.approve, { loanId: approved });

    const status = async () =>
      new Map(
        (await loansIn(alice, api.loans.incoming)).map((l) => [
          l._id,
          [l.status, l.closedReason],
        ]),
      );
    expect((await status()).get(overlapping)).toEqual([
      "declined",
      "dates_taken",
    ]);

    // A request for different dates is untouched.
    const separate = await carol.mutation(api.loans.request, {
      toolId,
      startDate: day(10),
      endDate: day(11),
    });
    const other = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(20),
      endDate: day(21),
    });
    await alice.mutation(api.loans.approve, { loanId: other });
    expect((await status()).get(separate)).toEqual(["pending", undefined]);
  });

  it("leaves an overlapping expired request to expire, not to be declined", async () => {
    // Regression: an expired request was auto-declined ("dates_taken", with
    // a "declined" email) instead of being closed as expired.
    const { t, alice, bob, carol, toolId } = await setup();
    const expired = await carol.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    await t.run((ctx) =>
      ctx.db.patch("loans", expired, { startDate: day(-1) }),
    );
    const approved = await bob.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(1),
    });

    const card = async (id: Id<"loans">) =>
      (await loansIn(alice, api.loans.incoming)).find((l) => l._id === id);
    // The warning doesn't count it as a request approval would decline.
    expect((await card(approved))?.overlappingPending).toBe(0);

    await alice.mutation(api.loans.approve, { loanId: approved });
    expect((await card(expired))?.status).toBe("pending");

    await t.mutation(internal.loans.expire, {});
    const closed = await card(expired);
    expect([closed?.status, closed?.closedReason]).toEqual([
      "cancelled",
      "expired",
    ]);
  });
});

describe("listing validation", () => {
  const base = {
    name: "Ladder",
    category: "other" as const,
    condition: "good" as const,
    description: "",
  };

  it.each([
    ["a blank name", { name: "   " }],
    ["an 81-character name", { name: "x".repeat(81) }],
    ["a 501-character description", { description: "x".repeat(501) }],
  ])("rejects %s", async (_, override) => {
    const { bob } = await setup();
    await expect(
      bob.mutation(api.tools.create, { ...base, ...override }),
    ).rejects.toThrow(code("INVALID"));
  });

  it("rejects an unknown category or condition", async () => {
    const { bob } = await setup();
    await expect(
      bob.mutation(api.tools.create, {
        ...base,
        category: "weapons" as "other",
      }),
    ).rejects.toThrow();
    await expect(
      bob.mutation(api.tools.create, {
        ...base,
        condition: "mint" as "good",
      }),
    ).rejects.toThrow();
  });

  it("trims the name", async () => {
    const { bob } = await setup();
    await bob.mutation(api.tools.create, { ...base, name: "  Ladder  " });
    expect((await bob.query(api.tools.mine, todayArgs))[0]?.name).toBe(
      "Ladder",
    );
  });
});

describe("automation activity on a loan card", () => {
  type Row = {
    key: string;
    kind?:
      | "request_notification"
      | "overdue_reminder"
      | "due_soon_reminder"
      | "pickup_reminder"
      | "pending_nudge"
      | "overdue_owner_alert";
    at: number;
    status?: "queued" | "sent" | "failed";
    failure?: "email_failed" | "n8n_rejected" | "n8n_unreachable";
  };

  async function loanWith(rows: (loanId: Id<"loans">) => Row[]) {
    const s = await setup();
    const loanId = await s.bob.mutation(api.loans.request, {
      toolId: s.toolId,
      startDate: day(0),
      endDate: day(1),
    });
    await s.alice.mutation(api.loans.approve, { loanId });
    await s.t.run(async (ctx) => {
      for (const r of rows(loanId))
        await ctx.db.insert("automationEvents", {
          loanId,
          kind: r.kind ?? "request_notification",
          status: r.status ?? "sent",
          idempotencyKey: r.key,
          attempts: 1,
          failure: r.failure,
          updatedAt: r.at,
        });
    });
    return { ...s, loanId };
  }

  const overdueRows = (loanId: Id<"loans">, count: number): Row[] =>
    Array.from({ length: count }, (_, i) => ({
      key: `overdue:${loanId}:${day(-i)}`,
      kind: "overdue_reminder",
      at: 1_000 + i,
    }));

  /** One email of each kind, to both sides. */
  const everyEmail = (loanId: Id<"loans">): Row[] => [
    { key: `notify:${loanId}:loan.requested`, at: 100 },
    { key: `notify:${loanId}:loan.approved`, at: 200 },
    { key: `pickup:${loanId}`, kind: "pickup_reminder", at: 300 },
    { key: `pickup_owner:${loanId}`, kind: "pickup_reminder", at: 310 },
    { key: `nudge:${loanId}`, kind: "pending_nudge", at: 320 },
    { key: `due_soon:${loanId}`, kind: "due_soon_reminder", at: 400 },
    ...overdueRows(loanId, 3),
    { key: `overdue_owner:${loanId}`, kind: "overdue_owner_alert", at: 2_000 },
  ];

  const labels = (activity: { event?: string; reminder?: string }[]) =>
    activity.map((a) => a.event ?? a.reminder);

  it("gives the borrower only the emails sent to them, newest first", async () => {
    const { bob } = await loanWith(everyEmail);
    const [loan] = await loansIn(bob, api.loans.myRequests);
    expect(labels(loan?.activity ?? [])).toEqual([
      "overdue",
      "due_soon",
      "pickup",
      "loan.approved",
    ]);
    expect(loan?.activity[0]).toEqual({
      kind: "overdue_reminder",
      event: undefined,
      reminder: "overdue",
      to: "borrower",
      status: "sent",
      at: 1_002,
      failure: undefined,
    });
  });

  it("gives the lender their emails and the borrower's reminders", async () => {
    const { alice } = await loanWith(everyEmail);
    const [loan] = await loansIn(alice, api.loans.incoming);
    // The newest five: the borrower's overdue and due-soon reminders are
    // there, so the lender knows they were reminded; the borrower's loan
    // emails (e.g. the approval) never are.
    expect(loan?.activity.map((a) => [a.event ?? a.reminder, a.to])).toEqual([
      ["overdue_owner", "lender"],
      ["overdue", "borrower"],
      ["due_soon", "borrower"],
      ["nudge", "lender"],
      ["pickup_owner", "lender"],
    ]);
  });

  it("never gives the lender the borrower's loan emails", async () => {
    const { alice } = await loanWith((id) => [
      { key: `notify:${id}:loan.requested`, at: 100 },
      { key: `notify:${id}:loan.approved`, at: 200 },
      { key: `pickup:${id}`, kind: "pickup_reminder", at: 300 },
    ]);
    const [loan] = await loansIn(alice, api.loans.incoming);
    expect(labels(loan?.activity ?? [])).toEqual(["pickup", "loan.requested"]);
  });

  it("gives the lender the same list through a linked email", async () => {
    const { alice, loanId } = await loanWith(everyEmail);
    const linked = await alice.query(api.loans.linked, {
      loanId,
      side: "lender",
      ...todayArgs,
    });
    expect(labels(linked?.activity ?? [])).toEqual([
      "overdue_owner",
      "overdue",
      "due_soon",
      "nudge",
      "pickup_owner",
    ]);
  });

  it("gives an admin every email, with who it went to", async () => {
    const { admin, loanId } = await loanWith(everyEmail);
    const { page } = await admin.query(api.admin.loans, {
      ...firstPage,
      ...todayArgs,
    });
    const loan = page.find((l) => l._id === loanId);
    expect(loan?.activity.map((a) => [a.event ?? a.reminder, a.to])).toEqual([
      ["overdue_owner", "lender"],
      ["overdue", "borrower"],
      ["due_soon", "borrower"],
      ["nudge", "lender"],
      ["pickup_owner", "lender"],
    ]);
  });

  it("never reaches a third person", async () => {
    const { carol, loanId } = await loanWith(everyEmail);
    const seenByCarol: Id<"loans">[] = [
      ...(await loansIn(carol, api.loans.myRequests)),
      ...(await loansIn(carol, api.loans.incoming)),
    ].map((l) => l._id);
    expect(seenByCarol).not.toContain(loanId);
    expect(
      await carol.query(api.loans.linked, {
        loanId,
        side: "borrower",
        ...todayArgs,
      }),
    ).toBeNull();
  });

  it("shows only the latest daily overdue reminder", async () => {
    const { bob } = await loanWith((id) => overdueRows(id, 7));
    const [loan] = await loansIn(bob, api.loans.myRequests);
    expect(loan?.activity.map((a) => a.at)).toEqual([1_006]);
  });

  it("still shows the newest reminder on a loan with hundreds of them", async () => {
    // Regression: the query read the oldest 200 rows, so a long-overdue
    // loan stopped showing its latest reminders.
    const { bob } = await loanWith((id) => overdueRows(id, 250));
    const [loan] = await loansIn(bob, api.loans.myRequests);
    expect(loan?.activity.map((a) => a.at)).toEqual([1_249]);
  });

  it("keeps the lender's emails under months of the borrower's reminders", async () => {
    const { alice } = await loanWith((id) => [
      { key: `notify:${id}:loan.requested`, at: 100 },
      { key: `pickup_owner:${id}`, kind: "pickup_reminder", at: 200 },
      ...overdueRows(id, 120),
    ]);
    const [loan] = await loansIn(alice, api.loans.incoming);
    // Only the latest of the borrower's daily overdue reminders.
    expect(labels(loan?.activity ?? [])).toEqual([
      "overdue",
      "pickup_owner",
      "loan.requested",
    ]);
  });

  it("tells a member only whether their email bounced or wasn't sent", async () => {
    const { bob, alice, admin, loanId } = await loanWith((id) => [
      {
        key: `notify:${id}:loan.requested`,
        status: "failed",
        failure: "email_failed",
        at: 100,
      },
      {
        key: `notify:${id}:loan.approved`,
        status: "failed",
        failure: "n8n_rejected",
        at: 200,
      },
      {
        key: `pickup:${id}`,
        kind: "pickup_reminder",
        status: "failed",
        failure: "email_failed",
        at: 300,
      },
    ]);
    const [borrowerView] = await loansIn(bob, api.loans.myRequests);
    expect(
      borrowerView?.activity.map((a) => [a.event ?? a.reminder, a.failure]),
    ).toEqual([
      ["pickup", "email_failed"],
      ["loan.approved", "not_sent"],
    ]);
    // The lender's own bounce, which the borrower never sees. The
    // borrower's failed pickup reminder only shows as "not sent": whether
    // the borrower's address bounced is not the lender's business.
    const [lenderView] = await loansIn(alice, api.loans.incoming);
    expect(
      lenderView?.activity.map((a) => [a.event ?? a.reminder, a.failure]),
    ).toEqual([
      ["pickup", "not_sent"],
      ["loan.requested", "email_failed"],
    ]);
    const { page } = await admin.query(api.admin.loans, {
      ...firstPage,
      ...todayArgs,
    });
    expect(
      page.find((l) => l._id === loanId)?.activity.map((a) => a.failure),
    ).toEqual(["email_failed", "n8n_rejected", "email_failed"]);
    expect(
      JSON.stringify([borrowerView?.activity, lenderView?.activity]),
    ).not.toContain("@");
  });
});

describe("loan dates", () => {
  it("rejects a request whose start is after its end", async () => {
    const { bob, toolId } = await setup();
    await expect(
      bob.mutation(api.loans.request, {
        toolId,
        startDate: day(3),
        endDate: day(2),
      }),
    ).rejects.toThrow(failsWith("INVALID", /on or after the start/));
  });
});
