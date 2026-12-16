"use client";

import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  ACTIVITY_CATEGORIES,
  ACTIVITY_SORTS,
  PAGE_SIZE,
} from "@/convex/lib/constants";
import { oneOf } from "@/lib/oneOf";
import { useNow } from "@/hooks/useNow";
import { EmptyState } from "@/components/ui/EmptyState";
import { Loading } from "@/components/ui/Loading";
import { LoadMore } from "@/components/ui/LoadMore";
import { ActivityRow } from "@/components/admin/ActivityRow";
import { ResultCount } from "@/components/admin/ResultCount";
import type { ActivityParams } from "../types";

/** The activity list for the current search, sort and filters. */
export function ActivityList({ params }: { params: ActivityParams }) {
  const now = useNow();
  const entries = usePaginatedQuery(
    api.admin.activity,
    {
      search: params.q || undefined,
      sort: oneOf(params.sort, ACTIVITY_SORTS),
      category: oneOf(params.type, ACTIVITY_CATEGORIES),
    },
    { initialNumItems: PAGE_SIZE.activity },
  );

  return (
    <>
      {entries.status === "LoadingFirstPage" ? (
        <Loading />
      ) : entries.results.length === 0 ? (
        <EmptyState>
          {params.q ? "Nothing logged for that ID." : "Nothing logged yet."}
        </EmptyState>
      ) : (
        <>
          {params.q && (
            <ResultCount
              count={entries.results.length}
              more={entries.status !== "Exhausted"}
            />
          )}
          <ol className="divide-y divide-line card p-0">
            {entries.results.map((e) => (
              <ActivityRow key={e._id} e={e} now={now} />
            ))}
          </ol>
          <LoadMore
            key={JSON.stringify(params)}
            status={entries.status}
            onLoadMore={() => entries.loadMore(PAGE_SIZE.activity)}
            label="Load more entries"
          />
        </>
      )}
    </>
  );
}
