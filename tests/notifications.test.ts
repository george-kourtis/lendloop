import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { todayUtc } from "../convex/lib/dates";
import { firstPage, newTest, signedPost } from "./setup";

/**
 * Runs the real scheduled notification action against a fake n8n (stubbed
 * fetch) to check signing, data minimisation, retries and the activity log,
 * then n8n's signed status report back to Convex.
 */

const N8N_SECRET = "n8n-test-secret";
const CONVEX_SECRET = "convex-test-secret";
const URL = "http://n8n.test/webhook/lendloop-loan-events";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("LENDLOOP_N8N_WEBHOOK_URL", URL);
  vi.stubEnv("LENDLOOP_N8N_WEBHOOK_SECRET", N8N_SECRET);
  vi.stubEnv("LENDLOOP_CONVEX_AUTOMATION_SECRET", CONVEX_SECRET);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

async function requestLoan() {
  const t = newTest();
  const alice = t.withIdentity({
    subject: "alice",
    name: "Alice",
    email: "alice@example.com",
  });
  const bob = t.withIdentity({
    subject: "bob",
    name: "Bob",
    email: "bob@example.com",
  });
  await alice.mutation(api.users.store, {});
  await bob.mutation(api.users.store, {});
  const toolId = await alice.mutation(api.tools.create, {
    name: "Ladder",
    category: "hand_tools",
    condition: "good",
    description: "Private note: key under the mat",
  });
  const loanId = await bob.mutation(api.loans.request, {
    toolId,
    startDate: todayUtc(),
    endDate: todayUtc(),
  });
  return { t, alice, bob, loanId };
}

/** What n8n sends back after emailing (signed with the Convex secret). */
/** n8n's signed report to POST /automation/notifications. */
function report(body: unknown) {
  return signedPost("/automation/notifications", body, {
    secret: CONVEX_SECRET,
  });
}

/**
 * The loan's activity as an admin sees it: every row, with the raw failure
 * code (members get a coarser one; see lifecycle.test.ts).
 */
async function activityOf(t: Awaited<ReturnType<typeof requestLoan>>["t"]) {
  const admin = t.withIdentity({
    subject: "admin",
    name: "Admin",
    email: "admin@example.com",
    role: "admin",
  });
  await admin.mutation(api.users.store, {});
  const { page } = await admin.query(api.admin.loans, {
    ...firstPage,
    today: todayUtc(),
  });
  return page[0]!.activity;
}

describe("loan event notifications (Convex -> n8n)", () => {
  it("sends a signed, minimal payload and marks it queued", async () => {
    const fetchMock = vi.fn<Fetch>(
      async () => new Response('{"accepted":true}', { status: 202 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { t } = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(URL);
    const headers = init.headers as Record<string, string>;
    const body = init.body as string;

    // Signature is valid over the exact bytes sent.
    const expected = createHmac("sha256", N8N_SECRET)
      .update(`${headers["x-lendloop-timestamp"]}.${body}`)
      .digest("hex");
    expect(headers["x-lendloop-signature"]).toBe(`v1=${expected}`);

    // Only the fields the email needs: goes to the owner, nothing about Bob.
    const payload = JSON.parse(body);
    expect(Object.keys(payload).sort()).toEqual(
      [
        "endDate",
        "event",
        "eventId",
        "version",
        "loanId",
        "recipient",
        "startDate",
        "toolName",
      ].sort(),
    );
    expect(payload.event).toBe("loan.requested");
    expect(payload.recipient).toEqual({
      name: "Alice",
      email: "alice@example.com",
    });
    expect(body).not.toContain("bob");
    expect(body).not.toContain("key under the mat");

    // n8n accepted it; the email outcome comes later from n8n's report.
    expect(await activityOf(t)).toEqual([
      expect.objectContaining({
        kind: "request_notification",
        event: "loan.requested",
        status: "queued",
      }),
    ]);
  });

  it("records n8n's report, and a repeated report changes nothing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<Fetch>(async () => new Response("{}", { status: 202 })),
    );
    const { t, loanId } = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const sent = {
      loanId,
      idempotencyKey: `notify:${loanId}:loan.requested`,
      status: "sent",
    };
    const first = await t.fetch("/automation/notifications", report(sent));
    expect(await first.json()).toEqual({ ok: true, duplicate: false });
    const again = await t.fetch("/automation/notifications", report(sent));
    expect(await again.json()).toEqual({ ok: true, duplicate: true });

    // A late "failed" can never downgrade "sent".
    await t.fetch(
      "/automation/notifications",
      report({ ...sent, status: "failed" }),
    );
    expect(await activityOf(t)).toEqual([
      expect.objectContaining({ status: "sent", event: "loan.requested" }),
    ]);
  });

  it("stores a failure code, never the raw error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<Fetch>(async () => new Response("{}", { status: 202 })),
    );
    const { t, loanId } = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    await t.fetch(
      "/automation/notifications",
      report({
        loanId,
        idempotencyKey: `notify:${loanId}:loan.requested`,
        status: "failed",
        // Extra fields (like a raw SMTP error with an address) are ignored.
        detail: "550 <alice@example.com>: Recipient address rejected",
      }),
    );
    const activity = await activityOf(t);
    expect(activity).toEqual([
      expect.objectContaining({ status: "failed", failure: "email_failed" }),
    ]);
    expect(JSON.stringify(activity)).not.toContain("alice@example.com");
  });

  it("rejects a report whose key belongs to another loan", async () => {
    const { t, loanId } = await requestLoan();
    const res = await t.fetch(
      "/automation/notifications",
      report({
        loanId,
        idempotencyKey: "notify:someOtherLoan:loan.requested",
        status: "sent",
      }),
    );
    expect(res.status).toBe(422);
  });

  it("retries with backoff when n8n is down, then records the failure code", async () => {
    const fetchMock = vi.fn<Fetch>(
      async () => new Response("down", { status: 503 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { t } = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(await activityOf(t)).toEqual([
      expect.objectContaining({ status: "failed", failure: "n8n_error" }),
    ]);
  });

  it("treats a timeout as unreachable and retries it", async () => {
    // A fetch that never answers; Convex aborts it after its timeout.
    const fetchMock = vi.fn<Fetch>(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { t } = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(await activityOf(t)).toEqual([
      expect.objectContaining({ status: "failed", failure: "n8n_unreachable" }),
    ]);
  });

  it("retries a 404 (n8n restarting) as unreachable", async () => {
    // Regression: n8n answers 404 while its webhooks re-register after a
    // restart, and that counted as a permanent rejection: never retried.
    const fetchMock = vi.fn<Fetch>(
      async () => new Response("not registered", { status: 404 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { t } = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(await activityOf(t)).toEqual([
      expect.objectContaining({ status: "failed", failure: "n8n_unreachable" }),
    ]);
  });

  it("does not retry a rejected signature (4xx)", async () => {
    const fetchMock = vi.fn<Fetch>(
      async () => new Response("no", { status: 401 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { t } = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await activityOf(t)).toEqual([
      expect.objectContaining({ status: "failed", failure: "n8n_rejected" }),
    ]);
  });

  it("recovers if a retry gets through", async () => {
    const fetchMock = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(new Response("down", { status: 502 }))
      .mockResolvedValueOnce(new Response("{}", { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    const { t, loanId } = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await activityOf(t)).toEqual([
      expect.objectContaining({ status: "queued" }),
    ]);
    const [row] = await t.run((ctx) =>
      ctx.db
        .query("automationEvents")
        .withIndex("by_loan", (q) => q.eq("loanId", loanId))
        .collect(),
    );
    expect(row!.attempts).toBe(2);
    expect(row!.failure).toBeUndefined(); // the earlier 502 is cleared
  });

  it("skips a retry whose loan has moved on, so emails never arrive out of order", async () => {
    const fetchMock = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(new Response("down", { status: 502 }))
      .mockResolvedValue(new Response("{}", { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    const { t, bob, loanId } = await requestLoan();
    // Run only the first attempt of "loan.requested": it fails, and the
    // retry is scheduled 10 s later (that timer isn't fired yet).
    vi.runOnlyPendingTimers();
    await t.finishInProgressScheduledFunctions();
    // Before the retry runs, Bob cancels.
    await bob.mutation(api.loans.cancel, { loanId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const events = fetchMock.mock.calls.map(
      ([, init]) => JSON.parse(init.body as string).event,
    );
    // The request email was tried once (and failed); the stale retry was
    // skipped. Alice never got the request email, so she isn't emailed
    // about its cancellation either.
    expect(events).toEqual(["loan.requested"]);
    expect(await activityOf(t)).toEqual([
      expect.objectContaining({ event: "loan.requested", status: "skipped" }),
    ]);
  });

  it("records not_configured and sends nothing when n8n isn't set up", async () => {
    vi.stubEnv("LENDLOOP_N8N_WEBHOOK_URL", "");
    const fetchMock = vi.fn<Fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const { t } = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await activityOf(t)).toEqual([
      expect.objectContaining({ status: "failed", failure: "not_configured" }),
    ]);
  });

  it("re-sends a notification n8n accepted but never reported on", async () => {
    const fetchMock = vi.fn<Fetch>(
      async () => new Response("{}", { status: 202 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { t } = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Not stalled yet: nothing to do.
    expect(await t.mutation(internal.automation.redrive, {})).toEqual({
      scheduled: 0,
      abandoned: 0,
    });
    // 16 minutes later, still "queued": n8n must have lost it.
    vi.setSystemTime(Date.now() + 16 * 60_000);
    expect(await t.mutation(internal.automation.redrive, {})).toEqual({
      scheduled: 1,
      abandoned: 0,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Same event id, so n8n's duplicate check applies.
    const ids = fetchMock.mock.calls.map(
      ([, init]) => JSON.parse(init.body as string).eventId,
    );
    expect(ids[0]).toBe(ids[1]);
  });

  it("stops re-sending after a few extra tries", async () => {
    const fetchMock = vi.fn<Fetch>(
      async () => new Response("{}", { status: 202 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { t, loanId } = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    await t.run(async (ctx) => {
      const [row] = await ctx.db
        .query("automationEvents")
        .withIndex("by_loan", (q) => q.eq("loanId", loanId))
        .collect();
      await ctx.db.patch(row!._id, { attempts: 8 });
    });
    vi.setSystemTime(Date.now() + 16 * 60_000);
    expect(await t.mutation(internal.automation.redrive, {})).toEqual({
      scheduled: 0,
      abandoned: 1,
    });
    // Closed as failed, so the loan doesn't show "queued" forever and the
    // next run leaves it alone.
    expect(await activityOf(t)).toEqual([
      expect.objectContaining({ status: "failed", failure: "no_report" }),
    ]);
    expect(await t.mutation(internal.automation.redrive, {})).toEqual({
      scheduled: 0,
      abandoned: 0,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("re-sends a failed notification even behind 100+ that can't be re-sent", async () => {
    // Regression: the redrive took the first 100 failed rows, then filtered.
    // Bounced emails (never re-sent) filled those 100 for a whole day.
    const fetchMock = vi.fn<Fetch>(
      async () => new Response("{}", { status: 202 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { t, loanId } = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const now = Date.now();
    await t.run(async (ctx) => {
      for (const e of await ctx.db.query("automationEvents").collect())
        await ctx.db.delete(e._id);
      const failed = (
        failure: "email_failed" | "n8n_error",
        updatedAt: number,
      ) =>
        ctx.db.insert("automationEvents", {
          loanId,
          kind: "request_notification",
          idempotencyKey: `notify:${loanId}:loan.requested`,
          status: "failed",
          failure,
          attempts: 5,
          updatedAt,
        });
      // Older, so they come first in the index.
      for (let i = 0; i < 150; i++)
        await failed("email_failed", now - 3_600_000);
      await failed("n8n_error", now - 1_800_000);
    });

    expect(await t.mutation(internal.automation.redrive, {})).toEqual({
      scheduled: 1,
      abandoned: 0,
    });
  });

  it("closes a notification still queued after 24 hours without re-sending it", async () => {
    const fetchMock = vi.fn<Fetch>(
      async () => new Response("{}", { status: 202 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { t } = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    // E.g. the cron itself was down for a day: too late to email now.
    vi.setSystemTime(Date.now() + 25 * 60 * 60_000);
    expect(await t.mutation(internal.automation.redrive, {})).toEqual({
      scheduled: 0,
      abandoned: 1,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await activityOf(t)).toEqual([
      expect.objectContaining({ status: "failed", failure: "no_report" }),
    ]);
  });

  it("a re-sent event n8n already emailed ends as sent, with one row", async () => {
    // Fake n8n that emails each event once and reports back, but loses the
    // first report (the case the redrive exists for). On the re-send it
    // skips the email and reports "sent" again (see "Skip duplicates").
    const emailed = new Set<string>();
    let reports = 0;
    const ref: { t?: Awaited<ReturnType<typeof requestLoan>>["t"] } = {};
    const fetchMock = vi.fn<Fetch>(async (_url, init) => {
      const p = JSON.parse(init.body as string);
      emailed.add(p.eventId);
      if (reports++ > 0) {
        await ref.t!.fetch(
          "/automation/notifications",
          report({
            loanId: p.loanId,
            idempotencyKey: p.eventId,
            status: "sent",
          }),
        );
      }
      return new Response("{}", { status: 202 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { t } = await requestLoan();
    ref.t = t;
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.setSystemTime(Date.now() + 16 * 60_000);
    await t.mutation(internal.automation.redrive, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(emailed.size).toBe(1);
    const rows = await t.run((ctx) =>
      ctx.db.query("automationEvents").collect(),
    );
    expect(rows).toEqual([
      expect.objectContaining({ status: "sent", attempts: 2 }),
    ]);
    // Nothing left for the next run.
    vi.setSystemTime(Date.now() + 16 * 60_000);
    expect(await t.mutation(internal.automation.redrive, {})).toEqual({
      scheduled: 0,
      abandoned: 0,
    });
  });

  it("never sends again once n8n reported the email as sent", async () => {
    const fetchMock = vi.fn<Fetch>(
      async () => new Response("{}", { status: 202 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { t, loanId } = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    await t.fetch(
      "/automation/notifications",
      report({
        loanId,
        idempotencyKey: `notify:${loanId}:loan.requested`,
        status: "sent",
      }),
    );
    // A late duplicate run of the same event (e.g. a retry that was
    // already scheduled) must not email again.
    await t.action(internal.automation.sendLoanEvent, {
      loanId,
      event: "loan.requested",
      attempt: 2,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
