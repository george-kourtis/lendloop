"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { AdminTotal } from "@/components/admin/AdminTotal";

type Counts = FunctionReturnType<typeof api.admin.counts>;

/** An admin page's total, picked from the running totals (api.admin.counts). */
export function CountsTotal({
  label,
  value,
  detail,
}: {
  label: string;
  value: (counts: Counts) => number;
  detail?: (counts: Counts) => string;
}) {
  const counts = useQuery(api.admin.counts);

  return (
    <AdminTotal
      value={counts && value(counts)}
      label={label}
      detail={counts && detail ? detail(counts) : undefined}
    />
  );
}
