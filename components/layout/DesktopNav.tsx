"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV, isActive } from "@/lib/nav";
import { usePendingCount } from "@/hooks/usePendingCount";
import { AdminLink } from "@/components/layout/AdminLink";
import { PendingBadge } from "@/components/layout/PendingBadge";

export function DesktopNav() {
  const pathname = usePathname();
  const pending = usePendingCount();

  return (
    <nav
      aria-label="Main"
      className="hidden items-center gap-1 text-sm whitespace-nowrap lg:flex"
    >
      {NAV.map((link) => {
        const active = isActive(pathname, link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`rounded-md px-2.5 py-1.5 ${
              active
                ? "bg-primary-soft font-medium text-moss-800"
                : "text-ink-muted hover:bg-surface-muted"
            }`}
          >
            {link.label}
            {link.href === "/incoming" && <PendingBadge count={pending} />}
          </Link>
        );
      })}
      <AdminLink divider />
    </nav>
  );
}
