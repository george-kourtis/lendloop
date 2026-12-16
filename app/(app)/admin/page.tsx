"use client";

import { PageTitle } from "@/components/ui/PageTitle";
import { RequireAdmin } from "@/components/admin/RequireAdmin";
import { OverviewCards } from "./_components/OverviewCards";
import { RecentActivity } from "./_components/RecentActivity";

export default function AdminHomePage() {
  return (
    <RequireAdmin>
      <title>Admin · LendLoop</title>
      <PageTitle
        title="Admin"
        subtitle="Moderate listings, manage members and keep an eye on loans."
      />
      <OverviewCards />
      <RecentActivity />
    </RequireAdmin>
  );
}
