import { useSearchParams } from "next/navigation";

/**
 * List state (search, sort, filters) kept in the URL query string, so a
 * refresh, the back button or a shared link shows the same list. Values
 * equal to their default are left out to keep URLs short.
 *
 * `set` builds on the URL as it is now (`window.location`), not on the last
 * render's params: two quick changes (a filter, then the sort) would
 * otherwise each start from the same old URL, and the second would undo the
 * first. `history.replaceState` updates `window.location` at once, and
 * Next.js passes the change on to `useSearchParams`.
 */
export function useListParams<T extends Record<string, string>>(defaults: T) {
  const params = useSearchParams();

  const values = Object.fromEntries(
    Object.entries(defaults).map(([key, fallback]) => [
      key,
      params.get(key) ?? fallback,
    ]),
  ) as T;

  function set(updates: Partial<T>) {
    const next = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined || value === "" || value === defaults[key]) {
        next.delete(key);
      } else {
        next.set(key, value as string);
      }
    }
    const qs = next.toString();
    const path = window.location.pathname;
    window.history.replaceState(null, "", qs ? `${path}?${qs}` : path);
  }

  return [values, set] as const;
}
