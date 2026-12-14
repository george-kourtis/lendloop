import { createHmac } from "node:crypto";
import { expect } from "vitest";
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import { api } from "../convex/_generated/api";
import { todayUtc } from "../convex/lib/dates";
import { LOAN_SECTIONS } from "../convex/lib/constants";

// Every Convex function module, so convex-test can run them in-process.
export const modules = import.meta.glob("../convex/**/*.*s");

export function newTest() {
  return convexTest(schema, modules);
}

/**
 * A POST to one of Convex's /automation endpoints, signed the way n8n signs
 * it: the signature covers the timestamp, "POST <path>" and the raw body.
 * `raw` sends that exact body instead of JSON (bad input tests).
 */
export function signedPost(
  path: string,
  body: unknown,
  opts: { secret: string; ageSeconds?: number; raw?: string },
) {
  const raw = opts.raw ?? JSON.stringify(body);
  const ts = String(Math.floor(Date.now() / 1000) - (opts.ageSeconds ?? 0));
  const sig = createHmac("sha256", opts.secret)
    .update(`${ts}.POST ${path}.${raw}`)
    .digest("hex");
  return {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-lendloop-timestamp": ts,
      "x-lendloop-signature": `v1=${sig}`,
    },
    body: raw,
  };
}

const DAY = 24 * 60 * 60 * 1000;
/** A UTC date `offset` days from today, e.g. day(1) is tomorrow. */
export const day = (offset: number) => todayUtc(Date.now() + offset * DAY);

/**
 * Alice (owns a drill), Bob and Carol (borrowers) and an admin, each with a
 * Convex profile.
 */
export async function seedNeighbours() {
  const t = newTest();
  const as = (name: string, role?: "admin") =>
    t.withIdentity({ subject: name, name, email: `${name}@example.com`, role });
  const alice = as("alice");
  const bob = as("bob");
  const carol = as("carol");
  const admin = as("admin", "admin");
  for (const u of [alice, bob, carol, admin])
    await u.mutation(api.users.store, {});

  const toolId = await alice.mutation(api.tools.create, {
    name: "Cordless drill",
    category: "power_tools",
    condition: "good",
    description: "18V, two batteries",
  });
  return { t, alice, bob, carol, admin, toolId };
}

/**
 * Matches a ConvexError by its code and message, e.g.
 * `rejects.toThrow(failsWith("CONFLICT", /already booked/))`. Checking the
 * code too means a test can't pass on the right words with the wrong error.
 */
export const failsWith = (code: string, message: RegExp) =>
  expect.objectContaining({
    data: expect.objectContaining({
      code,
      message: expect.stringMatching(message),
    }),
  });

/** Args for a paginated query's first page (big enough for these tests). */
export const firstPage = { paginationOpts: { numItems: 50, cursor: null } };

/** `today` for queries that take the date from the client (lib/today.ts). */
export const todayArgs = { today: day(0) };

type Caller = ReturnType<ReturnType<typeof newTest>["withIdentity"]>;

/**
 * Everything in a member's Incoming requests (`api.loans.incoming`) or My
 * requests (`api.loans.myRequests`): the first page of every tab, in tab
 * order (waiting, active, history), newest first within a tab.
 */
export async function loansIn(
  caller: Caller,
  // Both have the same type, so one name stands for either.
  list: typeof api.loans.incoming,
  today = todayArgs.today,
) {
  const pages = await Promise.all(
    LOAN_SECTIONS.map((section) =>
      caller.query(list, { ...firstPage, section, today }),
    ),
  );
  return pages.flatMap((p) => p.page);
}
