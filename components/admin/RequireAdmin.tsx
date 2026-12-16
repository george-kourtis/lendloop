"use client";

import type { ReactNode } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { EmptyState } from "@/components/ui/EmptyState";
import { Loading } from "@/components/ui/Loading";

/**
 * Every admin route renders its content inside this, so the admin queries
 * only mount for admins. The real check is on the server: every admin
 * query and mutation rejects non-admins whatever the UI does.
 */
export function RequireAdmin({ children }: { children: ReactNode }) {
  const me = useQuery(api.users.me);
  if (me === undefined) return <Loading />;
  if (me?.role !== "admin") {
    return <EmptyState>This page is for admins only.</EmptyState>;
  }

  return <>{children}</>;
}
