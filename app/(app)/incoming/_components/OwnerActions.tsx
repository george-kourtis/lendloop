"use client";

import { api } from "@/convex/_generated/api";
import { LoanActionButton } from "@/components/loans/LoanActionButton";
import type { LoanView } from "@/types/loan";

/** What a lender can do with a loan, depending on its status. */
export function OwnerActions({ loan }: { loan: LoanView }) {
  const what = `${loan.tool.name} for ${loan.borrower.name}`;
  if (loan.status === "pending") {
    const others = loan.overlappingPending;
    return (
      <>
        {/* An expired request can only be declined (the server agrees). */}
        {!loan.isExpired && (
          <LoanActionButton
            mutation={api.loans.approve}
            loanId={loan._id}
            label="Approve"
            variant="primary"
            done={`Approved: ${what}.`}
            // Approving declines overlapping requests: say so first.
            confirm={
              others > 0
                ? {
                    question: `Approving will decline ${others} other overlapping request${others === 1 ? "" : "s"}.`,
                    confirmLabel: "Approve anyway",
                  }
                : undefined
            }
          />
        )}
        {/* Final, and emails the borrower straight away: ask first. */}
        <LoanActionButton
          mutation={api.loans.decline}
          loanId={loan._id}
          label="Decline"
          done={`Declined: ${what}.`}
          confirm={{
            question: `Decline ${loan.borrower.name}'s request? They'll be emailed.`,
            confirmLabel: "Yes, decline",
          }}
        />
      </>
    );
  }
  if (loan.withdrawable) {
    return (
      <LoanActionButton
        mutation={api.loans.withdraw}
        loanId={loan._id}
        label="Cancel loan"
        done={`Cancelled: ${what}.`}
        confirm={{
          question: `Cancel this loan? ${loan.borrower.name} will be emailed.`,
          confirmLabel: "Yes, cancel loan",
          cancelLabel: "Keep loan",
        }}
      />
    );
  }
  if (loan.status === "approved" && loan.hasStarted) {
    return (
      <LoanActionButton
        mutation={api.loans.markReturned}
        loanId={loan._id}
        label="Mark as returned"
        done={`${loan.tool.name} marked as returned.`}
        confirm={{
          question: `Is the ${loan.tool.name} back with you?`,
          confirmLabel: "Yes, it's back",
        }}
      />
    );
  }

  return null;
}
