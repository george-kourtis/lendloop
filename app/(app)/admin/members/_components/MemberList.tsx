"use client";

import Link from "next/link";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { MEMBER_SORTS, PAGE_SIZE } from "@/convex/lib/constants";
import { formatDay } from "@/lib/format";
import { EmptyState } from "@/components/ui/EmptyState";
import { Loading } from "@/components/ui/Loading";
import { LoadMore } from "@/components/ui/LoadMore";
import { TrustedBadge } from "@/components/ui/TrustedBadge";
import { TrustedToggle } from "./TrustedToggle";
import { ResultCount } from "@/components/admin/ResultCount";
import { IdText } from "@/components/admin/IdText";
import { oneOf } from "@/lib/oneOf";
import type { MemberParams } from "../types";

/** The members list for the current search, sort and filters. */
export function MemberList({ params }: { params: MemberParams }) {
  const members = usePaginatedQuery(
    api.admin.members,
    {
      search: params.q || undefined,
      sort: oneOf(params.sort, MEMBER_SORTS),
      trustedOnly: params.show === "trusted",
    },
    { initialNumItems: PAGE_SIZE.members },
  );

  return (
    <>
      {members.status === "LoadingFirstPage" ? (
        <Loading />
      ) : members.results.length === 0 ? (
        <EmptyState>
          {params.q ? "No members match that search." : "No members yet."}
        </EmptyState>
      ) : (
        <>
          {params.q && (
            <ResultCount
              count={members.results.length}
              more={members.status !== "Exhausted"}
            />
          )}
          <ul className="divide-y divide-line card p-0">
            {members.results.map((u) => (
              <li
                key={u._id}
                className="flex flex-wrap items-center justify-between gap-3 p-4"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    <span className="truncate">{u.name}</span>
                    {u.isTrustedLender && <TrustedBadge />}
                  </p>
                  <p className="truncate text-sm text-ink-muted">
                    {u.email || "No email"}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-sand-500">
                    <span>Joined {formatDay(u.joinedAt)}</span>
                    <Link
                      href={`/admin/listings?q=${u._id}&status=all`}
                      className="text-accent underline"
                    >
                      Listings
                    </Link>
                    <Link
                      href={`/admin/activity?q=${u._id}`}
                      className="text-accent underline"
                    >
                      Activity
                    </Link>
                    <IdText id={u._id} />
                  </p>
                </div>
                <TrustedToggle
                  userId={u._id}
                  trusted={u.isTrustedLender}
                  name={u.name}
                />
              </li>
            ))}
          </ul>
          <LoadMore
            key={JSON.stringify(params)}
            status={members.status}
            onLoadMore={() => members.loadMore(PAGE_SIZE.members)}
            label="Load more members"
          />
        </>
      )}
    </>
  );
}
