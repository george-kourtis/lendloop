"use client";

import Link from "next/link";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useToday } from "@/hooks/useToday";
import { LOAN_SORTS, LOAN_STATUSES, PAGE_SIZE } from "@/convex/lib/constants";
import { oneOf } from "@/lib/oneOf";
import { LOAN_STATUS_LABELS, formatDateTime } from "@/lib/format";
import { EmptyState } from "@/components/ui/EmptyState";
import { Loading } from "@/components/ui/Loading";
import { LoadMore } from "@/components/ui/LoadMore";
import { LoanCard } from "@/components/loans/LoanCard";
import { ResultCount } from "@/components/admin/ResultCount";
import { IdText } from "@/components/admin/IdText";
import type { LoanParams } from "../types";
import { AdminLoanActions } from "./AdminLoanActions";

/** The loans list for the current search, sort and filters. */
export function LoanList({ params }: { params: LoanParams }) {
  const today = useToday();
  const loans = usePaginatedQuery(
    api.admin.loans,
    {
      search: params.q || undefined,
      sort: oneOf(params.sort, LOAN_SORTS),
      status: oneOf(params.status, LOAN_STATUSES),
      today,
    },
    { initialNumItems: PAGE_SIZE.loans },
  );
  const status = oneOf(params.status, LOAN_STATUSES);

  return (
    <>
      {loans.status === "LoadingFirstPage" ? (
        <Loading />
      ) : loans.results.length === 0 ? (
        <EmptyState>
          {params.q
            ? "No loan or listing has that ID."
            : status
              ? `No ${LOAN_STATUS_LABELS[status].toLowerCase()} loans.`
              : "No loans yet."}
        </EmptyState>
      ) : (
        <>
          {params.q && (
            <ResultCount
              count={loans.results.length}
              more={loans.status !== "Exhausted"}
            />
          )}
          <ul className="space-y-3">
            {loans.results.map((loan) => (
              <LoanCard
                key={loan._id}
                loan={loan}
                perspective="admin"
                actions={
                  <>
                    <AdminLoanActions loan={loan} />
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-sand-500">
                      <span>Requested {formatDateTime(loan.requestedAt)}</span>
                      <Link
                        href={`/admin/listings?q=${loan.toolId}`}
                        className="text-accent underline"
                      >
                        Listing
                      </Link>
                      <Link
                        href={`/admin/activity?q=${loan._id}`}
                        className="text-accent underline"
                      >
                        History
                      </Link>
                      <IdText id={loan._id} />
                    </p>
                  </>
                }
              />
            ))}
          </ul>
          <LoadMore
            key={JSON.stringify(params)}
            status={loans.status}
            onLoadMore={() => loans.loadMore(PAGE_SIZE.loans)}
            label="Load more loans"
          />
        </>
      )}
    </>
  );
}
