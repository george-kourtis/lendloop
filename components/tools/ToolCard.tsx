import type { ReactNode } from "react";
import type { ToolView } from "@/types/tool";
import { CATEGORY_LABELS, CONDITION_LABELS, formatRange } from "@/lib/format";
import { Badge } from "@/components/ui/Badge";
import { TrustedBadge } from "@/components/ui/TrustedBadge";

export function ToolCard({
  tool,
  children,
}: {
  tool: ToolView;
  children?: ReactNode;
}) {
  return (
    <li
      className={`flex flex-col card ${
        // Your own listings get an accent border and a label, so they stand out.
        tool.isMine ? "border-l-4 border-l-moss-600" : ""
      }`}
    >
      {/* Badges go on their own row, so the name always has the card's full
        width (beside the badges, a long name was squeezed into a column). */}
      <div className="flex flex-col items-start gap-1">
        <h3 className="max-w-full min-w-0 font-medium wrap-anywhere">
          {tool.name}
        </h3>

        <div className="flex flex-wrap gap-1.5">
          {tool.availability !== "available" ? (
            <Badge tone="amber">On loan</Badge>
          ) : (
            <Badge tone="green">Available</Badge>
          )}
          {tool.isMine && <Badge tone="blue">Your listing</Badge>}
        </div>
      </div>
      <div className="mt-1 flex flex-wrap gap-1.5">
        <Badge>{CATEGORY_LABELS[tool.category]}</Badge>
        <Badge>Condition: {CONDITION_LABELS[tool.condition]}</Badge>
      </div>
      {tool.description && (
        <p className="mt-2 text-sm wrap-anywhere text-sand-700">
          {tool.description}
        </p>
      )}
      {!tool.isMine && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
          <span className="min-w-0 wrap-anywhere">
            Lent by{" "}
            <span className="font-medium text-sand-800">{tool.owner.name}</span>
          </span>
          {tool.owner.isTrustedLender && <TrustedBadge />}
        </p>
      )}
      {tool.bookings.length > 0 && (
        <p className="mt-1 text-xs text-sand-500">
          Booked:{" "}
          {tool.bookings
            .map((b) => formatRange(b.startDate, b.endDate))
            .join(", ")}
        </p>
      )}
      {children !== undefined && <div className="mt-auto pt-3">{children}</div>}
    </li>
  );
}
