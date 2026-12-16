import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { LoanSection } from "@/convex/lib/constants";
import type { LoanViewer } from "@/convex/lib/loanView";

/** A loan as the server returns it for the loan pages (parties, activity…). */
export type LoanView = FunctionReturnType<
  typeof api.loans.myRequests
>["page"][number];

/** Whose point of view the card is shown from ("You" instead of your name). */
export type LoanPerspective = LoanViewer;

/**
 * A loan action (approve, decline, cancel, withdraw, mark returned): each
 * takes the loan and the member's date (convex/lib/today.ts), so they share
 * one type.
 */
export type LoanMutation = typeof api.loans.approve;

export type Section = {
  id: "all" | LoanSection;
  title: string;
};
