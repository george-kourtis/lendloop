import { useQuery } from "convex/react";
import { useSearchParams } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { useToday } from "@/hooks/useToday";
import type { LoanSide } from "@/convex/lib/constants";

/** loans.linked's args, or "skip" without a `?loan=`. */
function linkedArgs(loanId: string | null, side: LoanSide, today: string) {
  return loanId === null ? "skip" : { loanId, side, today };
}

/**
 * The loan a notification email links to (`?loan=` on Incoming requests or
 * My requests). `undefined` while it loads; `null` without a link, or when
 * it isn't the member's loan on this side (an old or crafted link).
 */
export function useLinkedLoan(side: LoanSide) {
  const params = useSearchParams();
  const today = useToday();
  const linked = useQuery(
    api.loans.linked,
    linkedArgs(params.get("loan"), side, today),
  );

  return params.has("loan") ? linked : null;
}
