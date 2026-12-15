"use client";

import type { ReactNode } from "react";
import { AuthLoading, Authenticated, Unauthenticated } from "convex/react";
import { Loading } from "@/components/ui/Loading";
import { NotSignedIn } from "@/components/layout/NotSignedIn";
import { WhenStored } from "@/components/layout/WhenStored";

/**
 * Renders children only for a signed-in user whose Convex profile exists.
 * This is for UX only; Convex functions enforce access on their own.
 */
export function SignedInPage({ children }: { children: ReactNode }) {
  return (
    <>
      <AuthLoading>
        <Loading />
      </AuthLoading>
      <Unauthenticated>
        <NotSignedIn />
      </Unauthenticated>
      <Authenticated>
        <WhenStored>{children}</WhenStored>
      </Authenticated>
    </>
  );
}
