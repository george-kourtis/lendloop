"use client";

import Link from "next/link";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useToday } from "@/hooks/useToday";
import {
  LISTING_SORTS,
  LISTING_STATUSES,
  PAGE_SIZE,
} from "@/convex/lib/constants";
import { oneOf } from "@/lib/oneOf";
import { CATEGORY_LABELS, CONDITION_LABELS, formatDay } from "@/lib/format";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Loading } from "@/components/ui/Loading";
import { LoadMore } from "@/components/ui/LoadMore";
import { RemoveToolButton } from "@/components/tools/RemoveToolButton";
import { ResultCount } from "@/components/admin/ResultCount";
import { IdText } from "@/components/admin/IdText";
import type { ListingParams } from "../types";

/** The listings list for the current search, sort and filters. */
export function ListingList({ params }: { params: ListingParams }) {
  const today = useToday();
  const listings = usePaginatedQuery(
    api.admin.listings,
    {
      search: params.q || undefined,
      sort: oneOf(params.sort, LISTING_SORTS),
      status: oneOf(params.status, LISTING_STATUSES),
      today,
    },
    { initialNumItems: PAGE_SIZE.adminListings },
  );

  return (
    <>
      {listings.status === "LoadingFirstPage" ? (
        <Loading />
      ) : listings.results.length === 0 ? (
        <EmptyState>
          {params.q
            ? "No listings match that search."
            : params.status === "removed"
              ? "No removed listings."
              : "No listings yet."}
        </EmptyState>
      ) : (
        <>
          {params.q && (
            <ResultCount
              count={listings.results.length}
              more={listings.status !== "Exhausted"}
            />
          )}
          <ul className="divide-y divide-line card p-0">
            {listings.results.map((t) => {
              const isRemoved = t.removedAt !== undefined;
              return (
                <li
                  key={t._id}
                  className="flex flex-wrap items-start justify-between gap-3 p-4"
                >
                  <div className="min-w-0 flex-[1_1_16rem]">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      <span
                        className={`min-w-0 wrap-anywhere ${isRemoved ? "text-ink-muted" : ""}`}
                      >
                        {t.name}
                      </span>
                      {t.removedAt !== undefined ? (
                        <Badge tone="red">Removed</Badge>
                      ) : t.onLoan ? (
                        <Badge tone="amber">On loan</Badge>
                      ) : (
                        <Badge tone="green">Available</Badge>
                      )}
                    </p>
                    <p className="text-sm wrap-anywhere text-ink-muted">
                      {CATEGORY_LABELS[t.category]} ·{" "}
                      {CONDITION_LABELS[t.condition]} · by{" "}
                      <Link
                        href={`/admin/members?q=${t.owner._id}`}
                        className="text-accent underline"
                      >
                        {t.owner.name}
                      </Link>
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-sand-500">
                      <span>Listed {formatDay(t.createdAt)}</span>
                      {t.removedAt !== undefined && (
                        <span>
                          Removed {formatDay(t.removedAt)}
                          {t.removedBy &&
                            (t.removedBy.isAdmin
                              ? ` by ${t.removedBy.name} (admin)`
                              : " by the owner")}
                        </span>
                      )}
                      <Link
                        href={`/admin/loans?q=${t._id}`}
                        className="text-accent underline"
                      >
                        Loans
                      </Link>
                      <Link
                        href={`/admin/activity?q=${t._id}`}
                        className="text-accent underline"
                      >
                        History
                      </Link>
                      <IdText id={t._id} />
                    </p>
                  </div>
                  {!isRemoved && <RemoveToolButton tool={t} asAdmin />}
                </li>
              );
            })}
          </ul>
          <LoadMore
            key={JSON.stringify(params)}
            status={listings.status}
            onLoadMore={() => listings.loadMore(PAGE_SIZE.adminListings)}
            label="Load more listings"
          />
        </>
      )}
    </>
  );
}
