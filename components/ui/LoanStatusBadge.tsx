import type { LoanStatus } from "@/convex/lib/constants";
import { Badge } from "@/components/ui/Badge";
import { LOAN_STATUS_LABELS } from "@/lib/format";
import type { Tone } from "@/types/ui";

const LOAN_STATUS_TONE: Record<LoanStatus, Tone> = {
  pending: "amber",
  approved: "green",
  declined: "stone",
  cancelled: "stone",
  returned: "blue",
};

export function LoanStatusBadge({
  status,
  overdue,
  expired,
}: {
  status: LoanStatus;
  overdue?: boolean;
  expired?: boolean;
}) {
  if (overdue) return <Badge tone="red">Overdue</Badge>;
  if (expired) return <Badge tone="stone">Expired</Badge>;

  return (
    <Badge tone={LOAN_STATUS_TONE[status]}>{LOAN_STATUS_LABELS[status]}</Badge>
  );
}
