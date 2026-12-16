"use client";

import { useListParams } from "@/hooks/useListParams";
import { PageTitle } from "@/components/ui/PageTitle";
import { AdminToolbar } from "@/components/admin/AdminToolbar";
import { RequireAdmin } from "@/components/admin/RequireAdmin";
import { CountsTotal } from "@/components/admin/CountsTotal";
import { MemberList } from "./_components/MemberList";
import { MEMBER_PARAMS } from "./utils";

export default function AdminMembersPage() {
  const [params, setParams] = useListParams(MEMBER_PARAMS);

  return (
    <RequireAdmin>
      <title>Members · Admin · LendLoop</title>
      <PageTitle
        title="Members"
        subtitle="Everyone who has signed in. Mark the people you trust as Trusted Lenders."
        action={
          <CountsTotal
            label="members"
            value={(c) => c.users}
            detail={(c) => `${c.trustedLenders} Trusted Lenders`}
          />
        }
      />
      <AdminToolbar
        search={params.q}
        onSearch={(q) => setParams({ q })}
        searchLabel="Search members"
        searchHint="Name, email or member ID"
        selects={[
          {
            label: "Show",
            value: params.show,
            onChange: (show) => setParams({ show }),
            options: [
              { value: "all", label: "Everyone" },
              { value: "trusted", label: "Trusted Lenders" },
            ],
          },
          {
            label: "Sort",
            value: params.sort,
            onChange: (sort) => setParams({ sort }),
            options: [
              { value: "newest", label: "Newest first" },
              { value: "oldest", label: "Oldest first" },
              { value: "name", label: "Name A–Z" },
            ],
            disabledReason: params.q
              ? "Search results show best match first"
              : undefined,
          },
        ]}
      />
      <MemberList params={params} />
    </RequireAdmin>
  );
}
