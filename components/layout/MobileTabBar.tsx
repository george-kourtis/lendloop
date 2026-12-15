"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV, isActive } from "@/lib/nav";
import { usePendingCount } from "@/hooks/usePendingCount";
import { NavIcon } from "@/components/icons/NavIcon";

export function MobileTabBar() {
  const pathname = usePathname();
  const pending = usePendingCount();

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <ul className="mx-auto grid max-w-md grid-cols-4">
        {NAV.map((link) => {
          const active = isActive(pathname, link.href);
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`relative flex flex-col items-center gap-0.5 px-1 pt-2 pb-1.5 text-xs ${
                  active ? "font-medium text-moss-800" : "text-ink-muted"
                }`}
              >
                {/* Marker on the top edge for the current tab. */}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-moss-700"
                  />
                )}
                <span className="relative">
                  <NavIcon name={link.icon} />
                  {link.href === "/incoming" && pending > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-1.5 -right-2.5 min-w-4 rounded-full bg-warning px-1 text-center text-[10px] leading-4 font-semibold text-on-warning"
                    >
                      {pending}
                    </span>
                  )}
                </span>
                {link.short}
                {link.href === "/incoming" && pending > 0 && (
                  <span className="sr-only">
                    , {pending} waiting for your decision
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
