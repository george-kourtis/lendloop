"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/** One card per admin section, with its running total. */
export function OverviewCards() {
  const counts = useQuery(api.admin.counts);
  const cards = [
    {
      href: "/admin/members",
      title: "Members",
      value: counts?.users,
      detail: counts && `${counts.trustedLenders} Trusted Lenders`,
      text: "Search members and manage the Trusted Lender badge.",
    },
    {
      href: "/admin/listings",
      title: "Listings",
      value: counts?.toolsActive,
      detail: counts && `${counts.tools - counts.toolsActive} removed`,
      text: "Find listings by name or ID and remove ones that break the rules.",
    },
    {
      href: "/admin/loans",
      title: "Loans",
      value: counts?.loans,
      detail: "requests and loans",
      text: "Every loan in every state, by status or start date.",
    },
    {
      href: "/admin/activity",
      title: "Activity log",
      value: counts?.activity,
      detail: "entries",
      text: "Who did what, and every automated email.",
    },
  ];

  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {cards.map((c) => (
        <li key={c.href}>
          <Link
            href={c.href}
            className="group block h-full card transition-colors hover:border-clay-300"
          >
            <p className="flex items-baseline justify-between gap-3">
              <span className="font-medium group-hover:text-accent">
                {c.title}
              </span>
              <span className="font-display text-2xl font-semibold tabular-nums">
                {c.value === undefined ? "–" : c.value.toLocaleString("en-GB")}
              </span>
            </p>
            {c.detail && (
              <p className="text-right text-xs text-sand-500">{c.detail}</p>
            )}
            <p className="mt-2 text-sm text-ink-muted">{c.text}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
