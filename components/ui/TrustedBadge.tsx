import { Badge } from "@/components/ui/Badge";

export function TrustedBadge() {
  return (
    <Badge tone="blue">
      <span aria-hidden="true">✓&nbsp;</span>Trusted Lender
    </Badge>
  );
}
