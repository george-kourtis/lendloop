"use client";

import type { ReactNode } from "react";
import { useStoreUser } from "@/hooks/useStoreUser";
import { Loading } from "@/components/ui/Loading";
import { Problem } from "@/components/layout/Problem";

/** Renders children once the user's Convex profile exists. */
export function WhenStored({ children }: { children: ReactNode }) {
  const state = useStoreUser();
  if (state.status === "ready") return <>{children}</>;
  if (state.status === "error") {
    return (
      <Problem title="We couldn't load your profile">
        {state.message} Please refresh the page. If it keeps happening, check
        the Clerk session token claims described in the README.
      </Problem>
    );
  }

  return <Loading />;
}
