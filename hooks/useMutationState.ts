import { useCallback, useState } from "react";
import { errorMessage } from "@/lib/errors";

/**
 * Wraps a Convex mutation call with pending + error state, so buttons can be
 * disabled while running (no double submits) and show a readable error.
 */
export function useMutationState<Args extends unknown[]>(
  fn: (...args: Args) => Promise<unknown>,
) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (...args: Args): Promise<boolean> => {
      setPending(true);
      setError(null);
      try {
        await fn(...args);
        return true;
      } catch (err) {
        setError(errorMessage(err));
        return false;
      } finally {
        setPending(false);
      }
    },
    [fn],
  );

  return { run, pending, error };
}
