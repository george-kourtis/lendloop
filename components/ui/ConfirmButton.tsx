"use client";

import { useEffect, useRef, useState } from "react";
import { BUTTON_CLASS } from "@/lib/buttonVariants";
import type { ButtonVariant } from "@/types/ui";

/**
 * Two-step button for actions that are hard to undo: the first click swaps the
 * button for an inline question with a confirm and a dismiss button. When
 * the action itself is a cancellation, name the dismiss button after what
 * it keeps ("Keep loan"), so there aren't two "Cancel" buttons. Used instead of
 * window.confirm(), which looks like a system alert and can't be styled.
 */
export function ConfirmButton({
  label,
  question,
  confirmLabel,
  cancelLabel = "Cancel",
  onConfirm,
  variant = "secondary",
  disabled,
}: {
  label: string;
  question: string;
  confirmLabel: string;
  /** The dismiss button; "Cancel" unless the action is a cancellation. */
  cancelLabel?: string;
  onConfirm: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const yesRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);

  // Keep keyboard focus where the user is acting.
  useEffect(() => {
    if (asking) yesRef.current?.focus();
    else if (wasAsking.current) triggerRef.current?.focus();
    wasAsking.current = asking;
  }, [asking]);

  if (!asking) {
    return (
      <button
        type="button"
        ref={triggerRef}
        className={BUTTON_CLASS[variant]}
        // aria-disabled (not disabled) so focus can come back here after
        // "Yes" while the action is still running.
        aria-disabled={disabled ? true : undefined}
        onClick={() => !disabled && setAsking(true)}
      >
        {label}
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label={question}
      className="flex w-full flex-wrap items-center justify-between gap-2 rounded-md bg-surface-muted px-3 py-2"
      onKeyDown={(e) => e.key === "Escape" && setAsking(false)}
    >
      <span className="min-w-0 text-sm wrap-anywhere text-sand-800">
        {question}
      </span>
      <div className="space-x-2">
        <button
          type="button"
          ref={yesRef}
          className={BUTTON_CLASS[variant === "danger" ? "danger" : "primary"]}
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
        >
          {confirmLabel}
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => setAsking(false)}
        >
          {cancelLabel}
        </button>
      </div>
    </div>
  );
}
