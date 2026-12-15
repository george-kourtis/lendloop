import { useEffect, useState } from "react";

/** The current time, refreshed every `intervalMs`, so relative times like
 * "just now" don't go stale. */
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);

  return now;
}
