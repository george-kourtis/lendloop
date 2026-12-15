"use client";

import { RouteError } from "@/components/ui/RouteError";

/**
 * Error boundary for the signed-in pages. It sits inside the signed-in
 * layout, so the session checks around the page stay in place.
 */
export default function SignedInError(props: {
  error: unknown;
  retry: () => void;
}) {
  return <RouteError {...props} />;
}
