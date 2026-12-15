"use client";

import { useEffect } from "react";
import { ConvexError } from "convex/values";
import { errorMessage } from "@/lib/errors";
import { ErrorState } from "@/components/ui/ErrorState";

/**
 * What every error.tsx and global-error.tsx renders, e.g. when a query fails
 * because the session expired or an admin role was revoked mid-session.
 */
export function RouteError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  // Convex errors carry a message written for users; anything else doesn't.
  const message =
    error instanceof ConvexError
      ? errorMessage(error)
      : "Something went wrong while loading this page.";

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <ErrorState
      title="This page couldn't load"
      message={message}
      retry={retry}
    />
  );
}
