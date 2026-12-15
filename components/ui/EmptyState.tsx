import type { ReactNode } from "react";

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-dashed border-sand-300 p-8 text-center text-ink-muted">
      {children}
    </p>
  );
}
