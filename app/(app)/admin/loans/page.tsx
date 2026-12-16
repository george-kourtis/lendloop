"use client";

import { LOAN_STATUSES } from "@/convex/lib/constants";
import { useListParams } from "@/hooks/useListParams";
import { LOAN_STATUS_LABELS } from "@/lib/format";
import { PageTitle } from "@/components/ui/PageTitle";
import { AdminToolbar } from "@/components/admin/AdminToolbar";
import { RequireAdmin } from "@/components/admin/RequireAdmin";
import { CountsTotal } from "@/components/admin/CountsTotal";
import { LoanList } from "./_components/LoanList";
import { LOAN_PARAMS } from "./utils";

export default function AdminLoansPage() {
  const [params, setParams] = useListParams(LOAN_PARAMS);

  return (
    <RequireAdmin>
      <title>Loans · Admin · LendLoop</title>
      <PageTitle
        title="Loans"
        subtitle="Every borrow request and loan, in every state."
        action={
          <CountsTotal label="loans and requests" value={(c) => c.loans} />
        }
      />
      <AdminToolbar
        search={params.q}
        onSearch={(q) => setParams({ q })}
        searchLabel="Find by ID"
        searchHint="Loan ID, or a listing ID for all its loans"
        selects={[
          {
            label: "Status",
            value: params.status,
            onChange: (s) => setParams({ status: s }),
            options: [
              { value: "", label: "Any status" },
              ...LOAN_STATUSES.map((s) => ({
                value: s,
                label: LOAN_STATUS_LABELS[s],
              })),
            ],
          },
          {
            label: "Sort",
            value: params.sort,
            onChange: (sort) => setParams({ sort }),
            options: [
              { value: "newest", label: "Newest request" },
              { value: "oldest", label: "Oldest request" },
              { value: "start_desc", label: "Start date, latest" },
              { value: "start_asc", label: "Start date, earliest" },
            ],
          },
        ]}
      />
      <LoanList params={params} />
    </RequireAdmin>
  );
}
