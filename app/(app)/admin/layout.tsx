import { Suspense } from "react";
import { AdminShell } from "@/components/admin/AdminShell";
import { Loading } from "@/components/ui/Loading";

/**
 * Admin section: its own sidebar nav around each admin page. Every page
 * checks the user is an admin itself (RequireAdmin), and every admin query
 * checks again on the server.
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <AdminShell>
      {/* The pages read search/sort from the URL (useSearchParams). */}
      <Suspense fallback={<Loading />}>{children}</Suspense>
    </AdminShell>
  );
}
