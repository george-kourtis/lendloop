import type { ReactNode } from "react";
import { formatDate, formatRange } from "@/lib/format";
import { LoanStatusBadge } from "@/components/ui/LoanStatusBadge";
import { TrustedBadge } from "@/components/ui/TrustedBadge";
import { HighlightRing } from "@/components/ui/HighlightRing";
import { LoanActivity } from "@/components/loans/LoanActivity";
import type { ClosedReason } from "@/convex/lib/constants";
import type { LoanPerspective, LoanView } from "@/types/loan";

const CLOSED_REASON_TEXT: Record<ClosedReason, string> = {
  dates_taken: "Another request for these dates was approved.",
  listing_removed: "The listing was removed.",
  expired: "Expired: the start date passed without an answer.",
  withdrawn: "The lender cancelled this loan before it started.",
};

/** One loan with its parties, status, actions and automation activity. */
export function LoanCard({
  loan,
  perspective,
  actions,
  highlighted = false,
}: {
  loan: LoanView;
  perspective: LoanPerspective;
  actions?: ReactNode;
  /** The loan a notification email linked to: ringed briefly, focusable. */
  highlighted?: boolean;
}) {
  const lender = perspective === "lender" ? "You" : loan.owner.name;
  const borrower = perspective === "borrower" ? "You" : loan.borrower.name;

  return (
    <li
      id={`loan-${loan._id}`}
      tabIndex={highlighted ? -1 : undefined}
      className={`card ${highlighted ? "highlight-card" : ""}`}
    >
      {highlighted && <HighlightRing />}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-medium wrap-anywhere">
            {loan.tool.name}
            {loan.tool.removed && (
              <span className="ml-2 text-sm text-sand-500">
                (listing removed)
              </span>
            )}
          </h3>
          <p className="text-sm text-ink-muted">
            {formatRange(loan.startDate, loan.endDate)}
          </p>
          {/* Spacing, not a "·", separates the two: on a phone the borrower
            wraps to its own line, where a separator would dangle. */}
          <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm wrap-anywhere text-ink-muted">
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="min-w-0">Lender: {lender}</span>
              {loan.owner.isTrustedLender && <TrustedBadge />}
            </span>
            <span className="min-w-0">Borrower: {borrower}</span>
          </p>
          {loan.contact && (
            <p className="mt-1 text-sm wrap-anywhere text-ink-muted">
              {perspective === "lender" ? "Borrower" : "Lender"}&rsquo;s email:{" "}
              <a
                href={`mailto:${loan.contact.email}`}
                className="font-medium text-moss-800 underline"
              >
                {loan.contact.email}
              </a>
            </p>
          )}
          {loan.closedReason && (
            <p className="mt-1 text-sm text-ink-muted">
              {loan.closedReason === "withdrawn" && perspective === "lender"
                ? "You cancelled this loan before it started."
                : CLOSED_REASON_TEXT[loan.closedReason]}
            </p>
          )}
          {loan.isExpired && (
            <p className="mt-1 text-sm text-ink-muted">
              The start date has passed without an answer.
            </p>
          )}
          {loan.status === "approved" && !loan.hasStarted && (
            <p className="mt-1 text-sm text-ink-muted">
              Starts {formatDate(loan.startDate)}.
            </p>
          )}
        </div>
        <LoanStatusBadge
          status={loan.status}
          overdue={loan.isOverdue}
          // Waiting past its start, or already closed as expired.
          expired={loan.isExpired || loan.closedReason === "expired"}
        />
      </div>
      {actions !== undefined && (
        <div className="mt-3 flex flex-wrap items-center gap-2">{actions}</div>
      )}
      <LoanActivity activity={loan.activity} perspective={perspective} />
    </li>
  );
}
