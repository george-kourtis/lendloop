import type { ReactNode } from "react";

import type { Tone } from "@/types/ui";

const TONES: Record<Tone, string> = {
  green: "bg-primary-soft text-moss-800 ring-moss-600/20",
  amber: "bg-warning-soft text-warning ring-warning-line/20",
  red: "bg-danger-soft text-danger ring-danger-line/40",
  stone: "bg-surface-muted text-sand-700 ring-sand-500/20",
  blue: "bg-info-soft text-info ring-info-line/20",
};

export function Badge({
  tone = "stone",
  children,
}: {
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}
