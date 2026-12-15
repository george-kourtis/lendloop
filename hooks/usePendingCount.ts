import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useToday } from "@/hooks/useToday";

/** Pending requests on my tools, for the Incoming badge. */
export function usePendingCount() {
  const today = useToday();
  const count = useQuery(api.loans.pendingIncomingCount, { today });

  return count ?? 0;
}
