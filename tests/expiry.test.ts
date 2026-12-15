import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { LoanStatus } from "../convex/lib/constants";
import {
  day,
  failsWith,
  newTest,
  firstPage,
  todayArgs,
  loansIn,
  signedPost,
} from "./setup";

/**
 * Requests nobody answered: the 48h nudge to the owner (daily n8n reminder)
 * and expiry once the start date has passed (daily Convex job), with an
 * email to both people through the n8n notification webhook.
 */

const N8N_SECRET = "n8n-test-secret";
const CONVEX_SECRET = "convex-test-secret";
const HOUR = 60 * 60 * 1000;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("LENDLOOP_N8N_WEBHOOK_URL", "http://n8n.test/webhook");
  vi.stubEnv("LENDLOOP_N8N_WEBHOOK_SECRET", N8N_SECRET);
  vi.stubEnv("LENDLOOP_CONVEX_AUTOMATION_SECRET", CONVEX_SECRET);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A fake n8n that accepts every event; `sent()` lists what it was sent. */
function fakeN8n() {
  const fetchMock = vi.fn<Fetch>(
    async () => new Response("{}", { status: 202 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return () =>
    fetchMock.mock.calls
      .map(([, init]) => JSON.parse(init.body as string))
      .map((p) => `${p.event} -> ${p.recipient.email}`)
      .sort();
}

const signed = (
  path: string,
  body: unknown,
  opts: { secret?: string; ageSeconds?: number; raw?: string } = {},
) => signedPost(path, body, { secret: CONVEX_SECRET, ...opts });

/** Olivia owns a ladder, Ben borrows it. Loans are inserted directly. */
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
  const olivia = t.withIdentity({ tokenIdentifier: "test|owner" });
  const ben = t.withIdentity({ tokenIdentifier: "test|borrower" });
  const expire = () => t.mutation(internal.loans.expire, {});
  const nudges = async () => {
    const res = await t.fetch(
      "/automation/due-reminders",
      signed("/automation/due-reminders", {}),
    );
    const { reminders } = await res.json();
    return (reminders as { type: string; idempotencyKey: string }[])
      .filter((r) => r.type === "nudge")
      .map((r) => r.idempotencyKey);
  };
  return { t, ...ids, loan, olivia, ben, expire, nudges };
}

describe("expiring unanswered requests", () => {
  it("closes a request once its start date has passed, and emails both people", async () => {
    const sent = fakeN8n();
    const { t, loan, ben, expire } = await setup();
    const loanId = await loan(day(-1), day(2), "pending");

    expect(await expire()).toEqual({ expired: 1 });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const [view] = await loansIn(ben, api.loans.myRequests);
    expect(view).toMatchObject({
      _id: loanId,
      status: "cancelled",
      closedReason: "expired",
      isExpired: false, // closed now, no longer a pending request
    });
    expect(sent()).toEqual([
      "loan.expired -> ben@example.com",
      "loan.expired_owner -> olivia@example.com",
    ]);
  });

  it("leaves requests starting today, and loans that aren't pending", async () => {
    fakeN8n();
    const { loan, expire } = await setup();
    await loan(day(0), day(2), "pending");
    await loan(day(-1), day(2), "approved");
    await loan(day(-1), day(2), "declined");
    expect(await expire()).toEqual({ expired: 0 });
  });

  it("closes long-expired requests quietly, without emailing", async () => {
    const sent = fakeN8n();
    const { t, loan, expire } = await setup();
    await loan(day(-10), day(-8), "pending");
    expect(await expire()).toEqual({ expired: 1 });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(sent()).toEqual([]);
  });

  it("running it again changes and sends nothing", async () => {
    const sent = fakeN8n();
    const { t, loan, expire } = await setup();
    await loan(day(-1), day(2), "pending");
    await expire();
    expect(await expire()).toEqual({ expired: 0 });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(sent()).toHaveLength(2);
  });

  it("before the job runs, an expired request already can't be approved", async () => {
    fakeN8n();
    const { loan, olivia } = await setup();
    // Start date passed, end date still ahead: expired under the new rule.
    const loanId = await loan(day(-1), day(2), "pending");
    const [view] = await loansIn(olivia, api.loans.incoming);
    expect(view!.isExpired).toBe(true);
    expect(await olivia.query(api.loans.pendingIncomingCount, todayArgs)).toBe(
      0,
    );
    await expect(
      olivia.mutation(api.loans.approve, { loanId }),
    ).rejects.toThrow(failsWith("INVALID", /start date has already passed/));
    // Declining it is still allowed.
    await olivia.mutation(api.loans.decline, { loanId });
  });

  it("a request starting today can still be approved", async () => {
    fakeN8n();
    const { loan, olivia } = await setup();
    const loanId = await loan(day(0), day(1), "pending");
    await olivia.mutation(api.loans.approve, { loanId });
  });

  it("an expired request doesn't stop the borrower asking again", async () => {
    fakeN8n();
    const { loan, ben, toolId } = await setup();
    await loan(day(-1), day(2), "pending");
    expect(
      (await ben.query(api.tools.list, { ...firstPage, ...todayArgs })).page[0]!
        .hasPendingRequest,
    ).toBe(false);
    await ben.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
  });
});

describe("nudging the owner about a waiting request", () => {
  it("nudges once a request has waited 48 hours", async () => {
    const { loan, nudges } = await setup();
    const loanId = await loan(day(5), day(6), "pending");
    expect(await nudges()).toEqual([]);

    vi.setSystemTime(Date.now() + 47 * HOUR);
    expect(await nudges()).toEqual([]);
    vi.setSystemTime(Date.now() + 2 * HOUR);
    expect(await nudges()).toEqual([`nudge:${loanId}`]);
  });

  it("nudges only once, and never about answered or expired requests", async () => {
    const { t, loan, nudges } = await setup();
    const waiting = await loan(day(5), day(6), "pending");
    await loan(day(5), day(6), "approved");
    await loan(day(5), day(6), "declined");
    // Starts tomorrow: two days on it has expired instead.
    await loan(day(1), day(1), "pending");
    vi.setSystemTime(Date.now() + 49 * HOUR);
    expect(await nudges()).toEqual([`nudge:${waiting}`]);

    await t.fetch(
      "/automation/reminders",
      signed("/automation/reminders", {
        loanId: waiting,
        idempotencyKey: `nudge:${waiting}`,
        status: "sent",
      }),
    );
    expect(await nudges()).toEqual([]);
  });

  it("the nudge goes to the owner and doesn't name the borrower", async () => {
    const { t, loan } = await setup();
    await loan(day(5), day(6), "pending");
    vi.setSystemTime(Date.now() + 49 * HOUR);
    const res = await t.fetch(
      "/automation/due-reminders",
      signed("/automation/due-reminders", {}),
    );
    const [nudge] = (await res.json()).reminders;
    expect(nudge.recipient).toEqual({
      name: "Olivia",
      email: "olivia@example.com",
    });
    expect(JSON.stringify(nudge).toLowerCase()).not.toContain("ben");
  });
});
