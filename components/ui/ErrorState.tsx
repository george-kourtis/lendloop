"use client";

import Link from "next/link";

/**
 * Whole-page message for the 404 and error pages. It always offers a way
 * home, because these pages replace whatever the visitor was trying to use.
 */
export function ErrorState({
  title,
  message,
  retry,
}: {
  title: string;
  message: string;
  /** Error pages pass the boundary's retry; the 404 page has nothing to retry. */
  retry?: () => void;
}) {
  return (
    // An error replaces content the visitor was already looking at, so screen
    // readers should hear it. A 404 is just the page that loaded.
    <div
      role={retry ? "alert" : undefined}
      className="mx-auto mt-8 max-w-md card p-6 text-center"
    >
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="mt-2 text-ink-muted">{message}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {retry && (
          <button type="button" className="btn-primary" onClick={retry}>
            Try again
          </button>
        )}
        <Link href="/" className={retry ? "btn-secondary" : "btn-primary"}>
          Go to the home page
        </Link>
      </div>
    </div>
  );
}
