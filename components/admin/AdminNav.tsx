"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { CounterName } from "@/convex/lib/constants";

export const ADMIN_SECTIONS: {
  href: string;
  label: string;
  counter?: CounterName;
}[] = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/members", label: "Members", counter: "users" },
  { href: "/admin/listings", label: "Listings", counter: "toolsActive" },
  { href: "/admin/loans", label: "Loans", counter: "loans" },
  { href: "/admin/activity", label: "Activity log" },
];

/**
 * The admin section's own navigation: a sidebar from lg up, a single
 * "Admin section" dropdown on smaller screens (one line, never cut off).
 */
export function AdminNav() {
  const path = usePathname();
  const router = useRouter();
  const counts = useQuery(api.admin.counts);
  const isCurrent = (href: string) =>
    href === "/admin" ? path === "/admin" : path.startsWith(href);
  const current = ADMIN_SECTIONS.find((s) => isCurrent(s.href));
  const countOf = (s: (typeof ADMIN_SECTIONS)[number]) =>
    s.counter && counts ? counts[s.counter] : undefined;

  return (
    <>
      <div className="lg:hidden">
        <label htmlFor="admin-section" className="field-label">
          Admin section
        </label>
        <select
          id="admin-section"
          className="select-admin field-control border-clay-300"
          value={current?.href ?? "/admin"}
          onChange={(e) => router.push(e.target.value)}
        >
          {ADMIN_SECTIONS.map((s) => {
            const count = countOf(s);
            return (
              <option key={s.href} value={s.href}>
                {s.label}
                {count !== undefined
                  ? ` (${count.toLocaleString("en-GB")})`
                  : ""}
              </option>
            );
          })}
        </select>
      </div>
      <nav aria-label="Admin" className="hidden lg:block">
        <ul className="flex flex-col gap-1 text-sm">
          {ADMIN_SECTIONS.map((s) => {
            const active = isCurrent(s.href);
            const count = countOf(s);
            return (
              <li key={s.href}>
                <Link
                  href={s.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center justify-between gap-3 rounded-md px-3 py-2 ${
                    active
                      ? "bg-accent-soft font-medium text-accent shadow-[inset_3px_0_0_var(--color-accent)]"
                      : "text-ink-muted hover:bg-surface-muted"
                  }`}
                >
                  {s.label}
                  {count !== undefined && (
                    <span className="text-xs text-sand-500 tabular-nums">
                      {count.toLocaleString("en-GB")}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
