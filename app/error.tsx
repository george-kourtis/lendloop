"use client";

import { RouteError } from "@/components/ui/RouteError";

/**
 * Error boundary for everything under the root layout, including the home
 * page and the signed-in layout itself. The header stays, so people can
 * still get around.
 */
export default function RootError(props: {
  error: unknown;
  retry: () => void;
}) {
  return <RouteError {...props} />;
}
