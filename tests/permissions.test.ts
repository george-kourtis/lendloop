import { describe, expect, it } from "vitest";
import type { Id } from "../convex/_generated/dataModel";
import {
  can,
  assertCan,
  type AdminAction,
  type Viewer,
} from "../convex/lib/permissions";

const alice = "alice" as Id<"users">;
const bob = "bob" as Id<"users">;
const carol = "carol" as Id<"users">;

const user = (id: Id<"users">): Viewer => ({ _id: id, role: "user" });
const admin = (id: Id<"users">): Viewer => ({ _id: id, role: "admin" });

const aliceTool = { ownerId: alice };
// Bob borrows Alice's tool.
const loan = { ownerId: alice, borrowerId: bob };

describe("tool rules", () => {
  it("any signed-in member can list a tool", () => {
    expect(can(user(alice), { action: "tool.create" })).toBe(true);
    expect(can(admin(carol), { action: "tool.create" })).toBe(true);
  });

  it("only the owner can edit a listing (admins cannot)", () => {
    expect(can(user(alice), { action: "tool.update", tool: aliceTool })).toBe(
      true,
    );
    expect(can(user(bob), { action: "tool.update", tool: aliceTool })).toBe(
      false,
    );
    expect(can(admin(carol), { action: "tool.update", tool: aliceTool })).toBe(
      false,
    );
  });

  it("the owner or an admin can remove a listing", () => {
    expect(can(user(alice), { action: "tool.remove", tool: aliceTool })).toBe(
      true,
    );
    expect(can(admin(carol), { action: "tool.remove", tool: aliceTool })).toBe(
      true,
    );
    expect(can(user(bob), { action: "tool.remove", tool: aliceTool })).toBe(
      false,
    );
  });

  it("you cannot borrow your own tool", () => {
    expect(can(user(alice), { action: "loan.request", tool: aliceTool })).toBe(
      false,
    );
    expect(can(user(bob), { action: "loan.request", tool: aliceTool })).toBe(
      true,
    );
  });
});

describe("loan rules", () => {
  it("only the owner decides on a request (admins cannot)", () => {
    const action = "loan.decide";
    expect(can(user(alice), { action, loan })).toBe(true);
    expect(can(user(bob), { action, loan })).toBe(false);
    expect(can(user(carol), { action, loan })).toBe(false);
    expect(can(admin(carol), { action, loan })).toBe(false);
  });

  it("the owner or an admin can mark a loan returned", () => {
    const action = "loan.markReturned";
    expect(can(user(alice), { action, loan })).toBe(true);
    expect(can(user(bob), { action, loan })).toBe(false);
    expect(can(user(carol), { action, loan })).toBe(false);
    // So an absent lender can't keep a loan open forever.
    expect(can(admin(carol), { action, loan })).toBe(true);
  });

  it("only the borrower can cancel their request", () => {
    expect(can(user(bob), { action: "loan.cancel", loan })).toBe(true);
    expect(can(user(alice), { action: "loan.cancel", loan })).toBe(false);
    expect(can(admin(carol), { action: "loan.cancel", loan })).toBe(false);
  });

  it("only the lender can call off an approved loan (loan.withdraw)", () => {
    expect(can(user(alice), { action: "loan.withdraw", loan })).toBe(true);
    expect(can(user(bob), { action: "loan.withdraw", loan })).toBe(false);
    expect(can(admin(carol), { action: "loan.withdraw", loan })).toBe(false);
  });

  it("a member sees a loan in their own list, on their own side of it", () => {
    const view = (as: "lender" | "borrower") =>
      ({ action: "loan.view", loan, as }) as const;
    expect(can(user(alice), view("lender"))).toBe(true);
    expect(can(user(bob), view("borrower"))).toBe(true);
    // The other side's list doesn't hold it.
    expect(can(user(alice), view("borrower"))).toBe(false);
    expect(can(user(bob), view("lender"))).toBe(false);
    // Nobody else's list holds it, an admin's included.
    expect(can(user(carol), view("lender"))).toBe(false);
    expect(can(admin(carol), view("borrower"))).toBe(false);
  });
});

describe("admin-only rules", () => {
  it.each([
    "loan.viewAll",
    "user.viewAll",
    "user.setTrustedLender",
    "tool.viewAll",
    "tool.moderate",
    "activity.view",
  ] satisfies AdminAction[])("%s", (action) => {
    expect(can(admin(carol), { action })).toBe(true);
    expect(can(user(alice), { action })).toBe(false);
  });
});

it("assertCan throws a FORBIDDEN ConvexError", () => {
  expect(() => assertCan(user(bob), { action: "loan.viewAll" })).toThrow(
    expect.objectContaining({
      data: expect.objectContaining({ code: "FORBIDDEN" }),
    }),
  );
});
