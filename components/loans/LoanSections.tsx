"use client";

import type { ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { LOAN_SECTIONS as GROUPS } from "@/convex/lib/constants";
import { useLinkedLoan } from "@/hooks/useLinkedLoan";
import { useToday } from "@/hooks/useToday";
import { Loading } from "@/components/ui/Loading";
import { SectionTabs } from "@/components/ui/SectionTabs";
import type { LoanView, Section } from "@/types/loan";
import type { LoanSide } from "@/convex/lib/constants";
import { LinkedLoan } from "@/components/loans/LinkedLoan";
import { LoanGroup } from "@/components/loans/LoanGroup";

const TITLES: Record<LoanSide, Record<Section["id"], string>> = {
  lender: {
    all: "All",
    waiting: "Needs your decision",
    active: "Lent out",
    history: "History",
  },
  borrower: {
    all: "All",
    waiting: "Waiting for the lender",
    active: "Borrowing",
    history: "History",
  },
};

/** A capped count from loans.sectionCounts, e.g. "3" or "200+". */
const countText = (c: { count: number; more: boolean }) =>
  `${c.count}${c.more ? "+" : ""}`;

/**
 * A member's loans in groups: what needs attention, what's active, and
 * history, so pending requests aren't buried under old ones. Each group is
 * paginated on its own. Tabs (`?section=`) narrow the view to one group;
 * "All" shows every non-empty group in that order.
 */
export function LoanSections({
  side,
  empty,
  renderActions,
}: {
  side: LoanSide;
  /** Shown instead of the tabs when the member has no loans at all. */
  empty: ReactNode;
  renderActions?: (loan: LoanView) => ReactNode;
}) {
  const params = useSearchParams();
  const today = useToday();
  const counts = useQuery(api.loans.sectionCounts, { side, today });
  const linked = useLinkedLoan(side);

  const titles = TITLES[side];
  const current = GROUPS.find((g) => g === params.get("section")) ?? "all";

  // A loan linked from an email (?loan=) is pinned above the tabs and left
  // out of its group. Wait for it too, so the list doesn't jump.
  if (counts === undefined || linked === undefined) {
    return <Loading />;
  }

  const counted = {
    waiting: countText(counts.waiting),
    active: countText(counts.active),
    history: undefined,
  };
  const hasAny = {
    waiting: counts.waiting.count > 0,
    active: counts.active.count > 0,
    history: counts.hasHistory,
  };
  if (!GROUPS.some((g) => hasAny[g])) return <>{empty}</>;

  const visible =
    current === "all" ? GROUPS.filter((g) => hasAny[g]) : [current];

  return (
    <div className="space-y-8">
      {linked && (
        <LinkedLoan
          loan={linked}
          side={side}
          actions={renderActions?.(linked)}
        />
      )}
      <SectionTabs
        label="Filter loans"
        currentId={current}
        sections={[
          { id: "all", title: titles.all },
          ...GROUPS.map((g) => ({
            id: g,
            title: titles[g],
            count: counted[g],
          })),
        ]}
      />
      {visible.map((g) => (
        <LoanGroup
          key={g}
          side={side}
          section={g}
          title={titles[g]}
          count={counted[g]}
          alone={current !== "all"}
          renderActions={renderActions}
          hideId={linked?._id}
        />
      ))}
    </div>
  );
}
