"use client";

import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageTitle } from "@/components/ui/PageTitle";
import { LoanSections } from "@/components/loans/LoanSections";
import { OwnerActions } from "./_components/OwnerActions";

export default function IncomingPage() {
  return (
    <>
      <title>Incoming requests · LendLoop</title>
      <PageTitle
        title="Incoming requests"
        subtitle="Neighbours asking to borrow your tools."
      />
      <LoanSections
        side="lender"
        empty={
          <EmptyState>
            No requests for your tools yet.{" "}
            <Link
              href="/listings"
              className="font-medium text-moss-800 underline"
            >
              List another tool
            </Link>
          </EmptyState>
        }
        renderActions={(loan) => <OwnerActions loan={loan} />}
      />
    </>
  );
}
