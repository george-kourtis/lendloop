import type { ReactNode } from "react";
import { PAGE_TITLE_ID } from "@/contexts/AnnouncerProvider";

export function PageTitle({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {/* tabIndex -1: focus can land here when the acted-on card is gone. */}
        <h1
          id={PAGE_TITLE_ID}
          tabIndex={-1}
          className="text-2xl font-semibold tracking-tight focus:outline-none"
        >
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-ink-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
