import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../convex/_generated/dataModel";
import type {
  AutomationFailure,
  AutomationKind,
  LoanStatus,
} from "../convex/lib/constants";
import { day, newTest, signedPost } from "./setup";

/**
 * The daily admin digest (POST /automation/admin-digest): failed automation,
 * loans 3+ days overdue and requests that expired in the last 24 hours. It
 * goes to the ops inbox, so it must never name the people on a loan.
 */

const SECRET = "digest-test-secret";
const HOUR = 60 * 60 * 1000;

const signed = (
  path: string,
  body: unknown,
  opts: { secret?: string; ageSeconds?: number; raw?: string } = {},
) => signedPost(path, body, { secret: SECRET, ...opts });

beforeEach(() => {
  vi.stubEnv("LENDLOOP_CONVEX_AUTOMATION_SECRET", SECRET);
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

type Section<T> = { count: number; items: T[] };
type Digest = {
  date: string;
  failed: Section<{ loanId: string; what: string; failure: string | null }>;
  overdue: Section<{ loanId: string; toolName: string; daysOverdue: number }>;
  expired: Section<{ loanId: string; toolName: string }>;
};

/** Olivia lends a ladder to Ben. Loans and automation rows are inserted directly. */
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
  const loan = (
    startDate: string,
    endDate: string,
    status: LoanStatus,
    extra: {
      closedReason?: "expired" | "dates_taken";
      decidedAt?: number;
    } = {},
  ) =>
    t.run((ctx) =>
      ctx.db.insert("loans", {
        toolId: ids.toolId,
        ownerId: ids.owner,
        borrowerId: ids.borrower,
        startDate,
        endDate,
        status,
        ...extra,
      }),
    );
  const automation = (
    loanId: Id<"loans">,
    kind: AutomationKind,
    idempotencyKey: string,
    status: "sent" | "failed",
    opts: { failure?: AutomationFailure; updatedAt?: number } = {},
  ) =>
    t.run((ctx) =>
      ctx.db.insert("automationEvents", {
        loanId,
        kind,
        idempotencyKey,
        status,
        attempts: 1,
        failure: opts.failure,
        updatedAt: opts.updatedAt ?? Date.now(),
      }),
    );
  const digest = async (): Promise<Digest> => {
    const res = await t.fetch(
      "/automation/admin-digest",
      signed("/automation/admin-digest", {}),
    );
    expect(res.status).toBe(200);
    return res.json();
  };
  return { t, ...ids, loan, automation, digest };
}

describe("admin digest", () => {
  it("is empty when nothing needs attention", async () => {
    const { loan, digest } = await setup();
    await loan(day(-2), day(1), "approved");
    const d = await digest();
    expect(d.date).toBe(day(0));
    expect([d.failed.count, d.overdue.count, d.expired.count]).toEqual([
      0, 0, 0,
    ]);
  });

  it("lists failures from the last 24 hours, not older ones or successes", async () => {
    const { loan, automation, digest } = await setup();
    const loanId = await loan(day(1), day(3), "approved");
    await automation(
      loanId,
      "request_notification",
      `notify:${loanId}:loan.approved`,
      "failed",
      { failure: "no_report" },
    );
    await automation(loanId, "pickup_reminder", `pickup:${loanId}`, "failed", {
      failure: "email_failed",
    });
    await automation(
      loanId,
      "pickup_reminder",
      `pickup_owner:${loanId}`,
      "failed",
      { failure: "email_failed", updatedAt: Date.now() - 25 * HOUR },
    );
    await automation(
      loanId,
      "request_notification",
      `notify:${loanId}:loan.requested`,
      "sent",
    );

    const { failed } = await digest();
    expect(failed.count).toBe(2);
    expect(failed.items.map((f) => `${f.what} ${f.failure}`).sort()).toEqual([
      "loan.approved no_report",
      "pickup email_failed",
    ]);
  });

  it("lists loans 3 or more days overdue, the same rule as the lender's notice", async () => {
    const { loan, digest } = await setup();
    await loan(day(-5), day(-2), "approved"); // 2 days: not yet
    const three = await loan(day(-6), day(-3), "approved");
    const ten = await loan(day(-12), day(-10), "approved");
    await loan(day(-12), day(-10), "returned"); // back: not overdue

    const { overdue } = await digest();
    expect(overdue.count).toBe(2);
    expect(
      overdue.items.map((o) => [o.loanId, o.toolName, o.daysOverdue]),
    ).toEqual([
      [ten, "Ladder", 10],
      [three, "Ladder", 3],
    ]);
  });

  it("lists requests that expired in the last 24 hours only", async () => {
    const { loan, digest } = await setup();
    const now = Date.now();
    const recent = await loan(day(-1), day(1), "cancelled", {
      closedReason: "expired",
      decidedAt: now - HOUR,
    });
    await loan(day(-3), day(1), "cancelled", {
      closedReason: "expired",
      decidedAt: now - 30 * HOUR,
    });
    await loan(day(1), day(2), "cancelled", { decidedAt: now - HOUR }); // borrower cancelled
    await loan(day(1), day(2), "declined", {
      closedReason: "dates_taken",
      decidedAt: now - HOUR,
    });

    const { expired } = await digest();
    expect(expired).toEqual({
      count: 1,
      items: [expect.objectContaining({ loanId: recent, toolName: "Ladder" })],
    });
  });

  it("never includes the names or emails of the people on a loan", async () => {
    const { loan, automation, digest } = await setup();
    const loanId = await loan(day(-6), day(-3), "approved");
    await automation(
      loanId,
      "overdue_owner_alert",
      `overdue_owner:${loanId}`,
      "failed",
      { failure: "email_failed" },
    );
    await loan(day(-1), day(1), "cancelled", {
      closedReason: "expired",
      decidedAt: Date.now(),
    });
    const text = JSON.stringify(await digest()).toLowerCase();
    expect(text).toContain("ladder");
    for (const personal of ["olivia", "ben", "@example.com"]) {
      expect(text).not.toContain(personal);
    }
  });

  it("caps each list but keeps the full count", async () => {
    const { loan, digest } = await setup();
    for (let i = 0; i < 25; i++) await loan(day(-8), day(-4), "approved");
    const { overdue } = await digest();
    expect(overdue.count).toBe(25);
    expect(overdue.items).toHaveLength(20);
  });

  it("rejects unsigned requests", async () => {
    const { t } = await setup();
    const res = await t.fetch("/automation/admin-digest", {
      method: "POST",
      body: "{}",
    });
    expect(res.status).toBe(401);
  });
});
