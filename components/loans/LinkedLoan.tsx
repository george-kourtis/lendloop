"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { LoanView } from "@/types/loan";
import type { LoanSide } from "@/convex/lib/constants";
import { LoanCard } from "@/components/loans/LoanCard";

/**
 * The loan a notification email linked to (`?loan=`), pinned above the
 * tabs: outlined, scrolled into view and focused, whichever page of its
 * group it is on. "Dismiss" drops `?loan=` and keeps the tab.
 */
export function LinkedLoan({
  loan,
  side,
  actions,
}: {
  loan: LoanView;
  side: LoanSide;
  actions?: ReactNode;
}) {
  const path = usePathname();
  const params = useSearchParams();

  const section = params.get("section");
  const dismissHref = section ? `${path}?section=${section}` : path;

  // Bring the card into view and move focus to it, so keyboard and
  // screen-reader users land there too. Once per link, not on live updates.
  useEffect(() => {
    const card = document.getElementById(`loan-${loan._id}`);
    if (!card) return;
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    card.scrollIntoView({
      block: "center",
      behavior: reduceMotion ? "auto" : "smooth",
    });
    card.focus({ preventScroll: true });
  }, [loan._id]);

  return (
    <section aria-labelledby="linked-loan">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id="linked-loan" className="font-semibold text-sand-800">
          From your email
        </h2>
        <Link
          href={dismissHref}
          replace
          scroll={false}
          className="text-sm font-medium text-moss-800 underline"
        >
          Dismiss
        </Link>
      </div>
      <ul>
        <LoanCard
          loan={loan}
          perspective={side}
          actions={actions}
          highlighted
        />
      </ul>
    </section>
  );
}
