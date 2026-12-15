"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { isActive } from "@/lib/nav";
import { ShieldIcon } from "@/components/icons/ShieldIcon";

/** The Admin pill, set apart from member links: a different kind of page. */
export function AdminLink({
  divider = false,
  className = "",
}: {
  divider?: boolean;
  className?: string;
}) {
  const pathname = usePathname();
  const me = useQuery(api.users.me);
  if (me?.role !== "admin") return null;
  const active = isActive(pathname, "/admin");

  return (
    <>
      {divider && (
        <span aria-hidden="true" className="mx-1.5 h-5 w-px bg-line" />
      )}
      <Link
        href="/admin"
        aria-current={active ? "page" : undefined}
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium ${
          active
            ? "border-accent bg-accent text-on-accent"
            : "border-clay-300 bg-accent-soft text-accent hover:border-accent"
        } ${className}`}
      >
        <ShieldIcon />
        Admin
      </Link>
    </>
  );
}
