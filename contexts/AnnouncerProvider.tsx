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

/** How long announce() watches the focused button for its card moving away. */
const FOLLOW_FOCUS_MS = 2000;

function focusPageTitle() {
  document.getElementById(PAGE_TITLE_ID)?.focus({ preventScroll: true });
}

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
 * disabled, focus moves to the page heading instead of being lost; so it
 * does if the button goes a moment later, when its card moves.
 */
export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<{ text: string; id: number } | null>(
    null,
  );

  const announce = useCallback((text: string) => {
    setMessage({ text, id: Date.now() });
    requestAnimationFrame(() => {
      const active = document.activeElement as HTMLElement | null;
      if (
        !active ||
        active === document.body ||
        !active.isConnected ||
        active.matches(":disabled")
      ) {
        focusPageTitle();
        return;
      }
      // The card can move a little later: its live query may update after
      // this frame, taking the focused button (ConfirmButton's trigger,
      // aria-disabled while it runs) with it. Follow it for a short while.
      const until = Date.now() + FOLLOW_FOCUS_MS;
      const follow = () => {
        if (!active.isConnected) {
          // Only if focus fell to <body>, not if the user moved it.
          if (document.activeElement === document.body) focusPageTitle();
        } else if (document.activeElement === active && Date.now() < until) {
          requestAnimationFrame(follow);
        }
      };
      requestAnimationFrame(follow);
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
