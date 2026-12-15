import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { todayUtc } from "../convex/lib/dates";
import { loansIn, newTest, signedPost } from "./setup";

const SECRET = "automation-test-secret";

const signed = (
  path: string,
  body: unknown,
  opts: { secret?: string; ageSeconds?: number; raw?: string } = {},
) => signedPost(path, body, { secret: SECRET, ...opts });

beforeEach(() => {
  vi.stubEnv("LENDLOOP_CONVEX_AUTOMATION_SECRET", SECRET);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** Seeds one approved loan that ended two days ago. */
async function seedOverdueLoan() {
  const t = newTest();
  const loanId = await t.run(async (ctx) => {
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
    const ended = todayUtc(Date.now() - 2 * 24 * 60 * 60 * 1000);
    return ctx.db.insert("loans", {
      toolId,
      ownerId: owner,
      borrowerId: borrower,
      startDate: ended,
      endDate: ended,
      status: "approved",
    });
  });
  return { t, loanId };
}

/** A document's fields without _id/_creationTime, to insert a copy. */
function omitSystem<T extends { _id: unknown; _creationTime: unknown }>(
  doc: T,
): Omit<T, "_id" | "_creationTime"> {
  const { _id, _creationTime, ...rest } = doc;
  return rest;
}

const reminderFor = (loanId: Id<"loans">, status = "sent") => ({
  loanId,
  idempotencyKey: `overdue:${loanId}:${todayUtc()}`,
  status,
});

describe("HTTP endpoints for n8n", () => {
  it("rejects unsigned, wrongly signed and stale requests", async () => {
    const { t } = await seedOverdueLoan();
    const path = "/automation/due-reminders";
    expect((await t.fetch(path, { method: "POST", body: "{}" })).status).toBe(
      401,
    );
    expect(
      (await t.fetch(path, signed(path, {}, { secret: "wrong" }))).status,
    ).toBe(401);
    expect(
      (await t.fetch(path, signed(path, {}, { ageSeconds: 301 }))).status,
    ).toBe(401);
    expect((await t.fetch(path, signed(path, {}))).status).toBe(200);
  });

  it("refuses a signed request replayed to another endpoint", async () => {
    // The admin digest and due-reminders both accept "{}". A captured
    // digest request must not claim (and so hide) today's reminders.
    const { t, loanId } = await seedOverdueLoan();
    const digestRequest = signed("/automation/admin-digest", {});
    const replay = await t.fetch("/automation/due-reminders", digestRequest);
    expect(replay.status).toBe(401);

    const res = await t.fetch(
      "/automation/due-reminders",
      signed("/automation/due-reminders", {}),
    );
    const { reminders } = (await res.json()) as {
      reminders: { loanId: string }[];
    };
    expect(reminders.map((r) => r.loanId)).toEqual([loanId]);
  });

  it("returns an overdue reminder with only the fields the email needs", async () => {
    const { t, loanId } = await seedOverdueLoan();
    const res = await t.fetch(
      "/automation/due-reminders",
      signed("/automation/due-reminders", {}),
    );
    const { reminders } = await res.json();
    expect(reminders).toEqual([
      {
        type: "overdue",
        loanId,
        idempotencyKey: `overdue:${loanId}:${todayUtc()}`,
        toolName: "Ladder",
        startDate: expect.any(String),
        endDate: expect.any(String),
        daysOverdue: 2,
        recipient: { name: "Ben", email: "ben@example.com" },
      },
    ]);
    expect(JSON.stringify(reminders)).not.toContain("olivia");
  });

  it("reminder write-back is idempotent: retries never create duplicates", async () => {
    const { t, loanId } = await seedOverdueLoan();
    const post = () =>
      t.fetch(
        "/automation/reminders",
        signed("/automation/reminders", reminderFor(loanId)),
      );

    expect(await (await post()).json()).toEqual({ ok: true, duplicate: false });
    expect(await (await post()).json()).toEqual({ ok: true, duplicate: true });
    expect(await (await post()).json()).toEqual({ ok: true, duplicate: true });

    const events = await t.run((ctx) =>
      ctx.db.query("automationEvents").collect(),
    );
    expect(events).toHaveLength(1);

    // Once reminded today, the loan is no longer returned to n8n.
    const res = await t.fetch(
      "/automation/due-reminders",
      signed("/automation/due-reminders", {}),
    );
    expect((await res.json()).reminders).toEqual([]);
  });

  it("offers a failed reminder again the same day, but never a sent one", async () => {
    const { t, loanId } = await seedOverdueLoan();
    const overdue = async () =>
      (
        await (
          await t.fetch(
            "/automation/due-reminders",
            signed("/automation/due-reminders", {}),
          )
        ).json()
      ).reminders;

    await t.fetch(
      "/automation/reminders",
      signed("/automation/reminders", reminderFor(loanId, "failed")),
    );
    expect(await overdue()).toHaveLength(1); // retried on the next run

    await t.fetch(
      "/automation/reminders",
      signed("/automation/reminders", reminderFor(loanId, "sent")),
    );
    expect(await overdue()).toHaveLength(0);
  });

  it("a failed reminder can later be upgraded to sent, never the reverse", async () => {
    const { t, loanId } = await seedOverdueLoan();
    const post = (status: string) =>
      t.fetch(
        "/automation/reminders",
        signed("/automation/reminders", reminderFor(loanId, status)),
      );
    await post("failed");
    await post("sent");
    await post("failed"); // late retry of an old failure: ignored
    const [event] = await t.run((ctx) =>
      ctx.db.query("automationEvents").collect(),
    );
    expect(event!.status).toBe("sent");
  });

  it("rejects an idempotency key that belongs to a different loan", async () => {
    const { t, loanId } = await seedOverdueLoan();
    // A real second loan, so this is an actual cross-loan write attempt.
    const otherLoan = await t.run(async (ctx) => {
      const loan = (await ctx.db.get(loanId))!;
      return ctx.db.insert("loans", { ...omitSystem(loan) });
    });
    const res = await t.fetch(
      "/automation/reminders",
      signed("/automation/reminders", {
        loanId,
        idempotencyKey: `overdue:${otherLoan}:${todayUtc()}`,
        status: "sent",
      }),
    );
    expect(res.status).toBe(422);
  });

  it("answers bad input with the right status, never 500", async () => {
    const { t, loanId } = await seedOverdueLoan();
    const post = (path: string, raw: string) =>
      t.fetch(path, signed(path, null, { raw }));
    const reminders = "/automation/reminders";

    // Too big: rejected before parsing.
    const big = JSON.stringify({ pad: "x".repeat(17 * 1024) });
    expect((await post(reminders, big)).status).toBe(413);
    // Signed, but not JSON / missing fields / unknown status.
    expect((await post(reminders, "{not json")).status).toBe(400);
    expect((await post(reminders, JSON.stringify({ loanId }))).status).toBe(
      400,
    );
    expect(
      (
        await t.fetch(
          reminders,
          signed(reminders, { ...reminderFor(loanId), status: "maybe" }),
        )
      ).status,
    ).toBe(400);
    // Well-formed, but the loan doesn't exist.
    const gone = await t.run(async (ctx) => {
      const loan = (await ctx.db.get(loanId))!;
      const id = await ctx.db.insert("loans", { ...omitSystem(loan) });
      await ctx.db.delete(id);
      return id;
    });
    expect(
      (await t.fetch(reminders, signed(reminders, reminderFor(gone)))).status,
    ).toBe(422);
    // A notification key on the reminders endpoint is refused.
    expect(
      (
        await t.fetch(
          reminders,
          signed(reminders, {
            loanId,
            idempotencyKey: `notify:${loanId}:loan.approved`,
            status: "sent",
          }),
        )
      ).status,
    ).toBe(422);
  });

  it("shows automation activity on the loan", async () => {
    const { t, loanId } = await seedOverdueLoan();
    await t.fetch(
      "/automation/reminders",
      signed("/automation/reminders", reminderFor(loanId)),
    );
    const ben = t.withIdentity({ tokenIdentifier: "test|borrower" });
    const [loan] = await loansIn(ben, api.loans.myRequests);
    expect(loan!.isOverdue).toBe(true);
    expect(loan!.activity).toEqual([
      expect.objectContaining({ kind: "overdue_reminder", status: "sent" }),
    ]);
  });
});
