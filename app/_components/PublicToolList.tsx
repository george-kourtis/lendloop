"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Authenticated,
  Unauthenticated,
  usePaginatedQuery,
} from "convex/react";
import { api } from "@/convex/_generated/api";
import { useToday } from "@/hooks/useToday";
import { PAGE_SIZE } from "@/convex/lib/constants";
import { CATEGORY_LABELS } from "@/lib/format";
import { EmptyState } from "@/components/ui/EmptyState";
import { Loading } from "@/components/ui/Loading";
import { LoadMore } from "@/components/ui/LoadMore";

/**
 * Read-only list for everyone: tools available today, name and category
 * only, no owner details.
 *
 * The server drops tools on loan from each page, so a page can come back
 * short. `wanted` is how many we mean to show; pages keep loading until we
 * have that many or there are no more listings.
 */
export function PublicToolList() {
  const [wanted, setWanted] = useState<number>(PAGE_SIZE.publicTools);
  const today = useToday();
  const {
    results: tools,
    status,
    loadMore,
  } = usePaginatedQuery(
    api.tools.listPublic,
    { today },
    { initialNumItems: PAGE_SIZE.publicTools },
  );

  // Still filling the first screenful: show the spinner, not a half list.
  const filling = status !== "Exhausted" && tools.length < wanted;

  useEffect(() => {
    if (status === "CanLoadMore" && tools.length < wanted) {
      loadMore(PAGE_SIZE.publicTools);
    }
  }, [status, tools.length, wanted, loadMore]);

  return (
    <section aria-labelledby="available-tools">
      <h2 id="available-tools" className="mb-3 text-lg font-semibold">
        Available in the neighbourhood
      </h2>
      {tools.length === 0 ? (
        filling ? (
          <Loading />
        ) : (
          <EmptyState>
            Nothing available to borrow right now.{" "}
            <Unauthenticated>Sign in to lend a tool!</Unauthenticated>
            <Authenticated>
              <Link
                href="/listings"
                className="font-medium text-moss-800 underline"
              >
                List a tool
              </Link>
            </Authenticated>
          </EmptyState>
        )
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tools.map((tool) => (
              <li key={tool._id} className="min-w-0 card">
                <p className="font-medium wrap-anywhere">{tool.name}</p>
                <p className="text-sm text-ink-muted">
                  {CATEGORY_LABELS[tool.category]}
                </p>
              </li>
            ))}
          </ul>
          <LoadMore
            status={filling ? "LoadingMore" : status}
            onLoadMore={() => setWanted((n) => n + PAGE_SIZE.publicTools)}
            label="Show more tools"
          />
        </>
      )}
    </section>
  );
}
