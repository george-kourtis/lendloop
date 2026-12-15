import { localDate } from "@/lib/localDate";
import { useNow } from "@/hooks/useNow";

/**
 * The member's own date ("YYYY-MM-DD"), for queries and loan actions that
 * take `today`. It's checked every minute, so an open page moves to the new
 * day at the member's midnight.
 */
export function useToday() {
  const now = useNow();

  return localDate(now);
}
