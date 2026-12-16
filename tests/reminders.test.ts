import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { MAX_BATCH_RESULTS, type LoanStatus } from "../convex/lib/constants";
import { day, loansIn, newTest, signedPost } from "./setup";

/**
 * The daily reminders n8n sends (POST /automation/due-reminders) and the
 * write-back (POST /automation/reminders). Loans are inserted directly with
 * the dates each case needs.
 */

const SECRET = "reminders-test-secret";

const signed = (
  path: string,
  body: unknown,
  opts: { secret?: string; ageSeconds?: number; raw?: string } = {},
) => signedPost(path, body, { secret: SECRET, ...opts });

beforeEach(() => {
  vi.stubEnv("LENDLOOP_CONVEX_AUTOMATION_SECRET", SECRET);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** Olivia lends a ladder to Ben. Add loans with `loan(...)`. */
async function setup() {
  const t = newTest();
  const ids = await t.run(async (ctx) => {
    const owner = await ctx.db.insert("users", {
      tokenIdentifier: "test|owner",
      name: "Olivia",
      email: "olivia@example.com",
      isTrustedLender: false,
    });
    const borrower = await ctx.db.insert("users", {
      tokenIdentifier: "test|borrower",
      name: "Ben",
      email: "ben@example.com",
      isTrustedLender: false,
    });
    const toolId = await ctx.db.insert("tools", {
      ownerId: owner,
      name: "Ladder",
      category: "hand_tools",
      condition: "good",
      description: "",
    });
    return { owner, borrower, toolId };
  });
  const loan = (startDate: string, endDate: string, status: LoanStatus) =>
    t.run((ctx) =>
      ctx.db.insert("loans", {
        toolId: ids.toolId,
        ownerId: ids.owner,
        borrowerId: ids.borrower,
        startDate,
        endDate,
        status,
      }),
    );
  const due = async (body: Record<string, unknown> = {}) => {
    const res = await t.fetch(
      "/automation/due-reminders",
      signed("/automation/due-reminders", body),
    );
    expect(res.status).toBe(200);
    return (await res.json()).reminders as {
      type: string;
      loanId: Id<"loans">;
      idempotencyKey: string;
      recipient: { name: string; email: string };
    }[];
  };
  const report = (loanId: string, idempotencyKey: string, status = "sent") =>
    t.fetch(
      "/automation/reminders",
      signed("/automation/reminders", { loanId, idempotencyKey, status }),
    );
  return { t, ...ids, loan, due, report };
}

const summary = (r: { type: string; recipient: { email: string } }) =>
  `${r.type} -> ${r.recipient.email}`;

describe("due-soon reminders", () => {
  it("reminds the borrower the day before and on the day the loan ends", async () => {
    const { loan, due } = await setup();
    const endsTomorrow = await loan(day(-2), day(1), "approved");
    const endsToday = await loan(day(-2), day(0), "approved");
    await loan(day(-5), day(2), "approved"); // ends later: nothing yet

    const reminders = await due();
    expect(reminders.map(summary).sort()).toEqual([
      "due_soon -> ben@example.com",
      "due_soon -> ben@example.com",
    ]);
    expect(reminders.map((r) => r.idempotencyKey).sort()).toEqual(
      [`due_soon:${endsTomorrow}`, `due_soon:${endsToday}`].sort(),
    );
  });

  it("is sent once per loan, but a failed one is offered again", async () => {
    const { loan, due, report } = await setup();
    const loanId = await loan(day(-2), day(1), "approved");
    const key = `due_soon:${loanId}`;

    await report(loanId, key, "failed");
    expect(await due()).toHaveLength(1);
    await report(loanId, key, "sent");
    expect(await due()).toHaveLength(0);

    // Tomorrow the loan ends "today", but the reminder already went out.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
    expect(await due()).toHaveLength(0);
  });

  it("isn't sent for loans that haven't started, or aren't approved", async () => {
    const { loan, due } = await setup();
    await loan(day(-2), day(1), "pending");
    await loan(day(-2), day(1), "returned");
    await loan(day(-2), day(1), "cancelled");
    expect(await due()).toEqual([]);
  });
});

describe("pickup reminders", () => {
  it("tells both people the day before an approved loan starts", async () => {
    const { loan, due } = await setup();
    const loanId = await loan(day(1), day(3), "approved");
    await loan(day(2), day(3), "approved"); // starts later: nothing yet
    await loan(day(1), day(3), "pending"); // not approved: nothing

    const reminders = await due();
    expect(reminders.map(summary).sort()).toEqual([
      "pickup -> ben@example.com",
      "pickup_owner -> olivia@example.com",
    ]);
    expect(reminders.map((r) => r.idempotencyKey).sort()).toEqual([
      `pickup:${loanId}`,
      `pickup_owner:${loanId}`,
    ]);
  });

  it("a one-day loan starting tomorrow gets pickup reminders, not due-soon", async () => {
    const { loan, due } = await setup();
    await loan(day(1), day(1), "approved");
    expect((await due()).map((r) => r.type).sort()).toEqual([
      "pickup",
      "pickup_owner",
    ]);
  });

  it("never tells one person the other's name or email", async () => {
    const { loan, due } = await setup();
    await loan(day(1), day(3), "approved");
    for (const r of await due()) {
      const other = r.type === "pickup_owner" ? "ben" : "olivia";
      expect(JSON.stringify(r).toLowerCase()).not.toContain(other);
    }
  });

  it("each person's reminder is tracked separately", async () => {
    const { loan, due, report } = await setup();
    const loanId = await loan(day(1), day(3), "approved");
    await report(loanId, `pickup:${loanId}`);
    expect((await due()).map(summary)).toEqual([
      "pickup_owner -> olivia@example.com",
    ]);
  });
});

describe("reminder write-back", () => {
  it("records the reminder type on the loan, shown only to its recipient", async () => {
    const { t, loan, report } = await setup();
    const loanId = await loan(day(1), day(3), "approved");
    expect((await report(loanId, `pickup_owner:${loanId}`)).status).toBe(200);

    const olivia = t.withIdentity({ tokenIdentifier: "test|owner" });
    const [owned] = await loansIn(olivia, api.loans.incoming);
    expect(owned!.activity).toEqual([
      expect.objectContaining({
        kind: "pickup_reminder",
        reminder: "pickup_owner",
        to: "lender",
        status: "sent",
      }),
    ]);
    // The owner's hand-over reminder is not the borrower's business.
    const ben = t.withIdentity({ tokenIdentifier: "test|borrower" });
    const [borrowed] = await loansIn(ben, api.loans.myRequests);
    expect(borrowed!.activity).toEqual([]);
  });

  it("rejects keys that are malformed or belong to another loan", async () => {
    const { loan, report } = await setup();
    const loanId = await loan(day(1), day(3), "approved");
    const other = await loan(day(1), day(3), "approved");
    for (const key of [
      `pickup:${other}`, // another loan's key
      `due_soon:${loanId}:extra`, // once-only keys have no date
      `overdue:${loanId}`, // overdue keys need one
      `overdue:${loanId}:tomorrow`,
      `unknown:${loanId}`,
      `notify:${loanId}:loan.approved`, // a notification, not a reminder
    ]) {
      expect((await report(loanId, key)).status, key).toBe(422);
    }
  });
});

describe("overdue notice to the owner", () => {
  it("tells the owner once a loan is 3 days overdue", async () => {
    const { loan, due } = await setup();
    const twoDays = await loan(day(-5), day(-2), "approved");
    const threeDays = await loan(day(-6), day(-3), "approved");

    const reminders = await due();
    expect(
      reminders.map((r) => `${r.type} ${r.idempotencyKey.split(":")[1]}`),
    ).toEqual(
      expect.arrayContaining([
        `overdue ${twoDays}`,
        `overdue ${threeDays}`,
        `overdue_owner ${threeDays}`,
      ]),
    );
    expect(reminders).toHaveLength(3);
    const owner = reminders.find((r) => r.type === "overdue_owner")!;
    expect(owner.recipient.email).toBe("olivia@example.com");
    expect(JSON.stringify(owner).toLowerCase()).not.toContain("ben");
  });

  it("is sent once, while the borrower keeps getting daily reminders", async () => {
    const { loan, due, report } = await setup();
    const loanId = await loan(day(-6), day(-3), "approved");
    await report(loanId, `overdue_owner:${loanId}`);
    await report(loanId, (await due())[0]!.idempotencyKey);
    expect(await due()).toEqual([]);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
    expect((await due()).map(summary)).toEqual(["overdue -> ben@example.com"]);
  });

  it("stops once the tool is marked returned", async () => {
    const { loan, due } = await setup();
    await loan(day(-6), day(-3), "returned");
    expect(await due()).toEqual([]);
  });
});

describe("a full batch", () => {
  it("keeps pickup and due-soon reminders when overdue loans fill it", async () => {
    // Regression: overdue loans were scanned first, so a backlog of them
    // filled the batch and the one-day reminders were lost.
    const { t, toolId, owner, borrower, loan, due } = await setup();
    await t.run(async (ctx) => {
      for (let i = 0; i < MAX_BATCH_RESULTS; i++)
        await ctx.db.insert("loans", {
          toolId,
          ownerId: owner,
          borrowerId: borrower,
          startDate: day(-3),
          endDate: day(-1),
          status: "approved",
        });
    });
    const pickup = await loan(day(1), day(2), "approved");
    const dueSoon = await loan(day(-2), day(0), "approved");

    const reminders = await due();
    expect(reminders).toHaveLength(MAX_BATCH_RESULTS);
    const keys = reminders.map((r) => r.idempotencyKey);
    expect(keys).toContain(`pickup:${pickup}`);
    expect(keys).toContain(`pickup_owner:${pickup}`);
    expect(keys).toContain(`due_soon:${dueSoon}`);
  });

  it("reaches the longest-overdue loans first, so none is skipped every day", async () => {
    // Regression: newest first, the same MAX_BATCH_RESULTS recent loans
    // filled every day's batch and the oldest never got a reminder.
    const { t, toolId, owner, borrower, loan, due } = await setup();
    const oldest = await loan(day(-30), day(-20), "approved");
    await t.run(async (ctx) => {
      for (let i = 0; i < MAX_BATCH_RESULTS; i++)
        await ctx.db.insert("loans", {
          toolId,
          ownerId: owner,
          borrowerId: borrower,
          startDate: day(-2),
          endDate: day(-1),
          status: "approved",
        });
    });

    const reminders = await due();
    expect(reminders).toHaveLength(MAX_BATCH_RESULTS);
    const keys = reminders.map((r) => r.idempotencyKey);
    expect(keys).toContain(`overdue:${oldest}:${day(0)}`);
    expect(keys).toContain(`overdue_owner:${oldest}`);
  });
});

describe("claiming reminders", () => {
  it("hands each reminder to one run only, so an overlapping run can't email it twice", async () => {
    // Regression: n8n sends before it reports back, so a "Run now" during
    // the scheduled run got (and emailed) the same reminders again.
    const { t, loan, due, report } = await setup();
    const loanId = await loan(day(1), day(3), "approved");

    expect(await due()).toHaveLength(2); // pickup + pickup_owner
    expect(await due()).toEqual([]); // claimed by the first run

    const rows = await t.run((ctx) =>
      ctx.db.query("automationEvents").collect(),
    );
    expect(rows.map((r) => [r.idempotencyKey, r.status]).sort()).toEqual([
      [`pickup:${loanId}`, "queued"],
      [`pickup_owner:${loanId}`, "queued"],
    ]);

    // A failed report releases the claim; a sent one closes it for good.
    await report(loanId, `pickup:${loanId}`, "failed");
    await report(loanId, `pickup_owner:${loanId}`, "sent");
    expect((await due()).map((r) => r.idempotencyKey)).toEqual([
      `pickup:${loanId}`,
    ]);
  });

  it("gives a retried fetch of the same run its claims back", async () => {
    // Regression: Convex claimed the reminders but the response never reached
    // n8n; its retry got an empty list and the one-day pickup was lost.
    const { t, loan, due, report } = await setup();
    const loanId = await loan(day(1), day(3), "approved");
    const keys = (r: { idempotencyKey: string }[]) =>
      r.map((x) => x.idempotencyKey).sort();
    const pickups = [`pickup:${loanId}`, `pickup_owner:${loanId}`].sort();

    expect(keys(await due({ runId: "4711" }))).toEqual(pickups); // response lost
    expect(keys(await due({ runId: "4711" }))).toEqual(pickups); // n8n's retry
    // Still one claim each: handing them out again records nothing new.
    const rows = await t.run((ctx) =>
      ctx.db.query("automationEvents").collect(),
    );
    expect(rows.map((r) => [r.status, r.attempts, r.claimId])).toEqual([
      ["queued", 1, "4711"],
      ["queued", 1, "4711"],
    ]);

    // Any other run, with or without an id, still can't email them.
    expect(await due({ runId: "4712" })).toEqual([]);
    expect(await due()).toEqual([]);

    // Once reported, a late retry of the same run doesn't get it again.
    await report(loanId, `pickup:${loanId}`, "sent");
    expect(keys(await due({ runId: "4711" }))).toEqual([
      `pickup_owner:${loanId}`,
    ]);
  });

  it("rejects a malformed run id", async () => {
    const { t } = await setup();
    for (const runId of ["", "a b", "x".repeat(65), 4711, null]) {
      const res = await t.fetch(
        "/automation/due-reminders",
        signed("/automation/due-reminders", { runId }),
      );
      expect(res.status, JSON.stringify(runId)).toBe(400);
    }
  });

  it("closes a claim n8n never reported on, instead of leaving it queued", async () => {
    // Regression: a claimed reminder whose day passed stayed "queued" forever.
    const { t, loan, due } = await setup();
    const loanId = await loan(day(1), day(3), "approved");
    await due();
    const close = () =>
      t.mutation(internal.reminders.closeStaleReminderClaims, {});
    const statuses = () =>
      t.run(async (ctx) =>
        (await ctx.db.query("automationEvents").collect()).map((e) => [
          e.status,
          e.failure,
        ]),
      );

    expect(await close()).toEqual({ closed: 0 }); // still in flight
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 61 * 60_000);
    expect(await close()).toEqual({ closed: 2 });
    expect(await statuses()).toEqual([
      ["failed", "no_report"],
      ["failed", "no_report"],
    ]);

    // Shown on the loan as a failure, not as an email still on its way.
    // The borrower sees their pickup reminder failed; the lender sees their
    // hand-over reminder and the borrower's (see toLoanView).
    const ben = t.withIdentity({ tokenIdentifier: "test|borrower" });
    const [view] = await loansIn(ben, api.loans.myRequests, day(0));
    expect(view?._id).toBe(loanId);
    expect(view?.activity.map((a) => [a.status, a.failure])).toEqual([
      ["failed", "not_sent"],
    ]);
    const olivia = t.withIdentity({ tokenIdentifier: "test|owner" });
    const [owned] = await loansIn(olivia, api.loans.incoming, day(0));
    expect(owned?.activity.map((a) => [a.to, a.status, a.failure])).toEqual([
      ["lender", "failed", "not_sent"],
      ["borrower", "failed", "not_sent"],
    ]);
    expect(await close()).toEqual({ closed: 0 });
  });

  it("offers a claim again once it is stale, so a crashed run loses nothing", async () => {
    const { loan, due } = await setup();
    await loan(day(-2), day(1), "approved");
    expect(await due()).toHaveLength(1);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 30 * 60_000);
    expect(await due()).toEqual([]); // still claimed after 30 minutes
    vi.setSystemTime(Date.now() + 31 * 60_000);
    expect(await due()).toHaveLength(1); // no report after an hour
  });
});
