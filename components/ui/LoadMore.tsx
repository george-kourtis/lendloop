"use client";

import { useEffect, useRef, useState } from "react";
import type { PaginationStatus } from "convex/react";

/**
 * "Load more" for a paginated list. New items are added below the ones
 * already shown, and focus stays on the button so keyboard users can keep
 * going. When the last page arrives the button is replaced by a note that
 * takes focus, so it isn't lost with the button.
 */
export function LoadMore({
  status,
  onLoadMore,
  label = "Load more",
}: {
  status: PaginationStatus;
  onLoadMore: () => void;
  label?: string;
}) {
  const [used, setUsed] = useState(false);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const exhausted = status === "Exhausted";
  const loading = status === "LoadingMore";

  useEffect(() => {
    if (exhausted && used) doneRef.current?.focus();
  }, [exhausted, used]);

  if (status === "LoadingFirstPage") return null;
  if (exhausted) {
    return used ? (
      <p
        ref={doneRef}
        tabIndex={-1}
        role="status"
        className="mt-4 text-center text-sm text-sand-500 focus:outline-none"
      >
        That&apos;s everything.
      </p>
    ) : null;
  }

  return (
    <div className="mt-4 flex justify-center">
      <button
        type="button"
        className="btn-secondary"
        aria-disabled={loading}
        onClick={() => {
          if (loading) return;
          setUsed(true);
          onLoadMore();
        }}
      >
        {loading ? "Loading…" : label}
      </button>
    </div>
  );
}
