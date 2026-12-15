"use client";

import {
  createContext,
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from "react";

const SHOW_MS = 5000;

/** Id of the page's <h1>: where focus goes when the acted-on card is gone. */
export const PAGE_TITLE_ID = "page-title";

/** Holds announce(); read it with useAnnounce (`hooks/useAnnounce.ts`). */
export const AnnounceContext = createContext<(message: string) => void>(() => {
  // No-op outside AnnouncerProvider.
});

/**
 * Confirms an action that changed the page, e.g. "Approved: Drill for Alex".
 * After Approve, Decline, Cancel or Delete the card moves to another tab or
 * disappears, so without this nothing tells the user it worked.
 *
 * The message is shown briefly and is a live region, so screen readers read
 * it out. If the button that was used has gone (focus fell to <body>) or is
 * disabled, focus moves to the page heading instead of being lost.
 */
export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<{ text: string; id: number } | null>(
    null,
  );

  const announce = useCallback((text: string) => {
    setMessage({ text, id: Date.now() });
    requestAnimationFrame(() => {
      const active = document.activeElement as HTMLElement | null;
      const lost =
        !active ||
        active === document.body ||
        !active.isConnected ||
        active.matches(":disabled");
      if (lost) {
        document.getElementById(PAGE_TITLE_ID)?.focus({ preventScroll: true });
      }
    });
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), SHOW_MS);
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <AnnounceContext.Provider value={announce}>
      {children}
      {/* Always mounted, so screen readers notice when its text changes. */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-24 z-50 flex justify-center px-4 lg:top-4"
      >
        {message && (
          <p
            key={message.id}
            className="rounded-md bg-ink px-4 py-2 text-sm text-on-ink shadow-lg"
          >
            {message.text}
          </p>
        )}
      </div>
    </AnnounceContext.Provider>
  );
}
