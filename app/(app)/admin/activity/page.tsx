"use client";

import { ACTIVITY_CATEGORIES } from "@/convex/lib/constants";
import { useListParams } from "@/hooks/useListParams";
import { PageTitle } from "@/components/ui/PageTitle";
import { CATEGORY_LABEL } from "@/components/admin/ActivityRow";
import { AdminToolbar } from "@/components/admin/AdminToolbar";
import { RequireAdmin } from "@/components/admin/RequireAdmin";
import { CountsTotal } from "@/components/admin/CountsTotal";
import { ActivityList } from "./_components/ActivityList";
import { ACTIVITY_PARAMS } from "./utils";

export default function AdminActivityPage() {
  const [params, setParams] = useListParams(ACTIVITY_PARAMS);

  return (
    <RequireAdmin>
      <title>Activity log · Admin · LendLoop</title>
      <PageTitle
        title="Activity log"
        subtitle="Read-only history: new listings, removals, loan decisions, badge changes and automated emails."
        action={<CountsTotal label="entries" value={(c) => c.activity} />}
      />
      <AdminToolbar
        search={params.q}
        onSearch={(q) => setParams({ q })}
        searchLabel="Find by ID"
        searchHint="Loan, listing or member ID"
        selects={[
          {
            label: "Type",
            value: params.type,
            onChange: (type) => setParams({ type }),
            options: [
              { value: "", label: "Everything" },
              ...ACTIVITY_CATEGORIES.map((c) => ({
                value: c,
                label: CATEGORY_LABEL[c],
              })),
            ],
          },
          {
            label: "Sort",
            value: params.sort,
            onChange: (sort) => setParams({ sort }),
            options: [
              { value: "newest", label: "Newest first" },
              { value: "oldest", label: "Oldest first" },
            ],
          },
        ]}
      />
      <ActivityList params={params} />
    </RequireAdmin>
  );
}
