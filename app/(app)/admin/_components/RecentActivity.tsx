"use client";

import Link from "next/link";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useNow } from "@/hooks/useNow";
import { Loading } from "@/components/ui/Loading";
import { ActivityRow } from "@/components/admin/ActivityRow";

/** The latest activity-log entries, linking to the full log. */
export function RecentActivity() {
  const now = useNow();
  const recent = usePaginatedQuery(
    api.admin.activity,
    {},
    { initialNumItems: 8 },
  );

  return (
    <section aria-labelledby="recent" className="mt-10">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 id="recent" className="font-semibold">
          Recent activity
        </h2>
        <Link
          href="/admin/activity"
          className="text-sm font-medium text-accent underline"
        >
          Full log
        </Link>
      </div>
      {recent.status === "LoadingFirstPage" ? (
        <Loading />
      ) : recent.results.length === 0 ? (
        <p className="text-sm text-ink-muted">Nothing logged yet.</p>
      ) : (
        <ol className="divide-y divide-line card p-0">
          {recent.results.map((e) => (
            <ActivityRow key={e._id} e={e} now={now} />
          ))}
        </ol>
      )}
    </section>
  );
}
