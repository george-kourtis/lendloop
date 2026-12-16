"use client";

import { useListParams } from "@/hooks/useListParams";
import { PageTitle } from "@/components/ui/PageTitle";
import { AdminToolbar } from "@/components/admin/AdminToolbar";
import { RequireAdmin } from "@/components/admin/RequireAdmin";
import { CountsTotal } from "@/components/admin/CountsTotal";
import { ListingList } from "./_components/ListingList";
import { LISTING_PARAMS } from "./utils";

export default function AdminListingsPage() {
  const [params, setParams] = useListParams(LISTING_PARAMS);

  return (
    <RequireAdmin>
      <title>Listings · Admin · LendLoop</title>
      <PageTitle
        title="Listings"
        subtitle="Every tool members have listed. Remove listings that break the rules."
        action={
          <CountsTotal
            label="active listings"
            value={(c) => c.toolsActive}
            detail={(c) => `${c.tools - c.toolsActive} removed`}
          />
        }
      />
      <AdminToolbar
        search={params.q}
        onSearch={(q) => setParams({ q })}
        searchLabel="Search listings"
        searchHint="Tool name, listing ID or owner's member ID"
        selects={[
          {
            label: "Status",
            value: params.status,
            onChange: (status) => setParams({ status }),
            options: [
              { value: "active", label: "Active" },
              { value: "removed", label: "Removed" },
              { value: "all", label: "All" },
            ],
          },
          {
            label: "Sort",
            value: params.sort,
            onChange: (sort) => setParams({ sort }),
            options: [
              {
                value: "newest",
                label:
                  params.status === "removed"
                    ? "Recently removed"
                    : "Newest first",
              },
              { value: "oldest", label: "Oldest first" },
              { value: "name", label: "Name A–Z" },
            ],
            disabledReason: params.q
              ? "Search results show best match first"
              : undefined,
          },
        ]}
      />
      <ListingList params={params} />
    </RequireAdmin>
  );
}
