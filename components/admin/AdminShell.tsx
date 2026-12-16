"use client";

import type { ReactNode } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { AdminNav } from "@/components/admin/AdminNav";

/**
 * Sidebar + content. The sidebar only shows for admins; the page itself
 * decides what a non-admin sees (each one is wrapped in RequireAdmin).
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const me = useQuery(api.users.me);
  if (me?.role !== "admin") return <>{children}</>;

  return (
    // minmax(0,1fr) on phones too: an implicit "auto" column would grow to
    // the full width of the sideways-scrolling nav and push the page wider
    // than the screen.
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-10">
      <aside className="min-w-0 lg:sticky lg:top-6 lg:self-start">
        <p className="mb-2 hidden px-3 text-xs font-semibold tracking-wide text-accent uppercase lg:block">
          Admin
        </p>
        <AdminNav />
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
