"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Filter tabs for a list page. Links (not buttons), so they can be opened in
 * a new tab and the selected one is announced via `aria-current`.
 */
export function SectionTabs({
  sections,
  currentId,
  label,
}: {
  sections: { id: string; title: string; count?: string }[];
  currentId: string;
  /** What the tabs filter, for screen readers, e.g. "Filter loans". */
  label: string;
}) {
  const path = usePathname();

  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {sections.map((s) => {
        const selected = s.id === currentId;
        return (
          <Link
            key={s.id}
            href={s.id === "all" ? path : `${path}?section=${s.id}`}
            replace
            scroll={false}
            aria-current={selected ? "page" : undefined}
            className={`inline-flex items-center rounded-md border px-2 py-1 text-sm pointer-coarse:min-h-11 pointer-coarse:px-3 ${
              selected
                ? "border-moss-300 bg-primary-soft font-medium text-moss-800"
                : "border-sand-300 text-sand-700 hover:bg-canvas"
            }`}
          >
            {s.title}
            {s.count !== undefined && (
              <span className="text-sand-500"> ({s.count})</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
