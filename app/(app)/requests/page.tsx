"use client";

import Link from "next/link";
import { api } from "@/convex/_generated/api";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageTitle } from "@/components/ui/PageTitle";
import { LoanActionButton } from "@/components/loans/LoanActionButton";
import { LoanSections } from "@/components/loans/LoanSections";

export default function RequestsPage() {
  return (
    <>
      <title>My requests · LendLoop</title>
      <PageTitle title="My requests" subtitle="Tools you asked to borrow." />
      <LoanSections
        side="borrower"
        empty={
          <EmptyState>
            You haven&apos;t asked to borrow anything yet.{" "}
            <Link href="/tools" className="font-medium text-moss-800 underline">
              Browse tools
            </Link>
          </EmptyState>
        }
        renderActions={(loan) =>
          loan.cancellable ? (
            <LoanActionButton
              mutation={api.loans.cancel}
              loanId={loan._id}
              label={
                loan.status === "pending" ? "Cancel request" : "Cancel loan"
              }
              done={`${loan.status === "pending" ? "Request" : "Loan"} for ${loan.tool.name} cancelled.`}
              // Undoing an approval affects the lender, so ask first.
              confirm={
                loan.status === "approved"
                  ? {
                      question: `Cancel your loan of ${loan.tool.name}? The lender will be told.`,
                      confirmLabel: "Yes, cancel",
                      cancelLabel: "Keep loan",
                    }
                  : undefined
              }
            />
          ) : undefined
        }
      />
    </>
  );
}
