"use client";

import { RouteError } from "@/components/ui/RouteError";
import { FONT_VARIABLES } from "@/lib/fonts";
import "./globals.css";

/**
 * Last-resort boundary for when the root layout itself fails, e.g. the Clerk
 * or Convex provider throws. It replaces the whole document, so it brings its
 * own <html>, styles and fonts, and can't use the header or the providers.
 */
export default function GlobalError(props: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <html lang="en" className={`${FONT_VARIABLES} h-full antialiased`}>
      <body className="min-h-full px-4 py-8 font-sans">
        {/* Error boundaries are client components, so no metadata export. */}
        <title>Something went wrong · LendLoop</title>
        <RouteError {...props} />
      </body>
    </html>
  );
}
