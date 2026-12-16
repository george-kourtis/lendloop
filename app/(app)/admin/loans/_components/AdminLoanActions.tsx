"use client";

import { api } from "@/convex/_generated/api";
import { LoanActionButton } from "@/components/loans/LoanActionButton";
import type { LoanView } from "@/types/loan";

/**
 * What an admin can do with a loan: close one in progress for its lender,
 * e.g. when the lender is unreachable or the listing was removed.
 */
export function AdminLoanActions({ loan }: { loan: LoanView }) {
  if (loan.status !== "approved" || !loan.hasStarted) return null;

  return (
    <LoanActionButton
      mutation={api.loans.markReturned}
      loanId={loan._id}
      label="Mark as returned"
      done={`${loan.tool.name} marked as returned.`}
      confirm={{
        question: `Close this loan for ${loan.owner.name}? The borrower will be told the ${loan.tool.name} is marked returned.`,
        confirmLabel: "Yes, mark returned",
      }}
    />
  );
}
