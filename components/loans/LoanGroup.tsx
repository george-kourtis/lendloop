"use client";

import type { ReactNode } from "react";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  PAGE_SIZE,
  type LoanSection,
  type LoanSide,
} from "@/convex/lib/constants";
import { useToday } from "@/hooks/useToday";
import { EmptyState } from "@/components/ui/EmptyState";
import { Loading } from "@/components/ui/Loading";
import { LoadMore } from "@/components/ui/LoadMore";
import type { LoanView } from "@/types/loan";
import { LoanCard } from "@/components/loans/LoanCard";

const LIST = {
  lender: api.loans.incoming,
  borrower: api.loans.myRequests,
} as const;

/**
 * One titled, paginated group of loan cards, e.g. "Needs your decision (2)".
 * Loads its own pages, so the groups on "All" each have their own Load more.
 */
export function LoanGroup({
  side,
  section,
  title,
  count,
  alone,
  renderActions,
  hideId,
}: {
  side: LoanSide;
  section: LoanSection;
  title: string;
  /** For the heading, e.g. "2" or "200+"; history has none. */
  count?: string;
  /** The only group on screen (its tab is picked): shown even when empty. */
  alone: boolean;
  renderActions?: (loan: LoanView) => ReactNode;
  /** The linked loan, pinned above the tabs instead (see LinkedLoan). */
  hideId?: string;
}) {
  const today = useToday();
  const loans = usePaginatedQuery(
    LIST[side],
    { section, today },
    { initialNumItems: PAGE_SIZE.memberLoans },
  );

  const headingId = `${side}-${section}`;
  const loading = loans.status === "LoadingFirstPage";
  const shown = loans.results.filter((l) => l._id !== hideId);
  const onlyHidden = shown.length < loans.results.length && shown.length === 0;

  // On "All", a group that emptied (its last request was just answered)
  // steps aside instead of saying "Nothing here". So does one whose only
  // loan is the linked one, already on screen above.
  if (onlyHidden || (!alone && !loading && shown.length === 0)) return null;

  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="mb-3 font-semibold text-sand-800">
        {title}
        {count !== undefined && (
          <span className="font-normal text-sand-500"> ({count})</span>
        )}
      </h2>
      {loading ? (
        <Loading />
      ) : shown.length === 0 ? (
        <EmptyState>Nothing here yet.</EmptyState>
      ) : (
        <>
          <ul className="space-y-3">
            {shown.map((loan) => (
              <LoanCard
                key={loan._id}
                loan={loan}
                perspective={side}
                actions={renderActions?.(loan)}
              />
            ))}
          </ul>
          <LoadMore
            status={loans.status}
            onLoadMore={() => loans.loadMore(PAGE_SIZE.memberLoans)}
            label={`Load more (${title})`}
          />
        </>
      )}
    </section>
  );
}
