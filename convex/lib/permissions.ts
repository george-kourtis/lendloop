import { fail } from "./errors";
import type { Id } from "../_generated/dataModel";
import type { LoanSide } from "./constants";

/**
 * The whole access-control policy of LendLoop in one pure function.
 *
 * Every query and mutation that touches someone else's data calls
 * `assertCan(viewer, check)`. Keeping the rules here (and not scattered
 * across handlers) means they are easy to read, review and unit-test.
 */

export type Role = "admin" | "user";

export type Viewer = {
  _id: Id<"users">;
  role: Role;
};

type OwnedTool = { ownerId: Id<"users"> };
type LoanParties = { ownerId: Id<"users">; borrowerId: Id<"users"> };

/** Actions only an admin may take. They need no tool or loan to check. */
export type AdminAction =
  | "loan.viewAll"
  | "user.viewAll"
  | "tool.viewAll"
  | "tool.moderate"
  | "activity.view"
  | "user.setTrustedLender";

export type Check =
  | { action: "tool.create" }
  | { action: "tool.update"; tool: OwnedTool }
  | { action: "tool.remove"; tool: OwnedTool }
  | { action: "loan.request"; tool: OwnedTool }
  | { action: "loan.cancel"; loan: LoanParties }
  // The lender calls off an approved loan before it starts.
  | { action: "loan.withdraw"; loan: LoanParties }
  | { action: "loan.decide"; loan: LoanParties } // approve or decline
  | { action: "loan.markReturned"; loan: LoanParties }
  // One loan from a member's own list: Incoming (as lender) or My requests
  // (as borrower). Admins see others' loans through loan.viewAll instead.
  | { action: "loan.view"; loan: LoanParties; as: LoanSide }
  | { action: AdminAction };

export function can(viewer: Viewer, check: Check): boolean {
  const isAdmin = viewer.role === "admin";
  switch (check.action) {
    case "tool.create":
      // Any signed-in member may lend. Kept here so every write goes
      // through this policy (e.g. a future "banned members can't list").
      return true;
    case "tool.update":
      return check.tool.ownerId === viewer._id;
    case "tool.remove":
      return check.tool.ownerId === viewer._id || isAdmin;
    case "loan.request":
      // You can't borrow your own tool.
      return check.tool.ownerId !== viewer._id;
    case "loan.cancel":
      return check.loan.borrowerId === viewer._id;
    case "loan.decide":
    case "loan.withdraw":
      return check.loan.ownerId === viewer._id;
    case "loan.markReturned":
      // Admins too: an absent lender must not keep a loan (and the listing
      // it holds) open forever.
      return check.loan.ownerId === viewer._id || isAdmin;
    case "loan.view":
      return check.as === "lender"
        ? check.loan.ownerId === viewer._id
        : check.loan.borrowerId === viewer._id;
    case "loan.viewAll":
    case "user.viewAll":
    case "tool.viewAll":
    case "tool.moderate":
    case "activity.view":
    case "user.setTrustedLender":
      return isAdmin;
  }
}

export function assertCan(viewer: Viewer, check: Check): void {
  if (!can(viewer, check)) {
    fail("FORBIDDEN", "You are not allowed to do that.");
  }
}
