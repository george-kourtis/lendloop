/**
 * Moves keyboard focus to the element with `id` once it appears. Used when a
 * button is swapped for a form (or back), which would otherwise drop focus
 * to <body>. Retries for a short while because some swaps wait for a live
 * Convex query to update.
 */
export function focusWhenReady(id: string, timeoutMs = 1500) {
  const until = Date.now() + timeoutMs;
  const tryFocus = () => {
    const el = document.getElementById(id);
    if (el) el.focus();
    else if (Date.now() < until) requestAnimationFrame(tryFocus);
  };
  requestAnimationFrame(tryFocus);
}
