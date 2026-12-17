"use client";

import { useMutation } from "convex/react";
import type { Id } from "@/convex/_generated/dataModel";
import { useMutationState } from "@/hooks/useMutationState";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { BUTTON_CLASS } from "@/lib/buttonVariants";
import type { ButtonVariant } from "@/types/ui";
import { ErrorText } from "@/components/ui/ErrorText";
import { useAnnounce } from "@/hooks/useAnnounce";
import { useToday } from "@/hooks/useToday";
import type { LoanMutation } from "@/types/loan";

/**
 * A button that runs one loan mutation, shows its error inline, and
 * confirms success (the card usually moves or disappears afterwards).
 */
export function LoanActionButton({
  mutation,
  loanId,
  label,
  variant = "secondary",
  confirm,
  done,
}: {
  mutation: LoanMutation;
  loanId: Id<"loans">;
  label: string;
  /** Announced on success, e.g. "Approved: Drill for Alex." */
  done: string;
  variant?: ButtonVariant;
  /** Ask inline before running (for actions that are hard to undo). */
  confirm?: { question: string; confirmLabel: string; cancelLabel?: string };
}) {
  const call = useMutation(mutation);
  const { run, pending, error } = useMutationState(call);
  const announce = useAnnounce();
  const today = useToday();
  const act = async () => {
    if (await run({ loanId, today })) announce(done);
  };

  return (
    <>
      {confirm ? (
        <ConfirmButton
          label={label}
          variant={variant}
          disabled={pending}
          question={confirm.question}
          confirmLabel={confirm.confirmLabel}
          cancelLabel={confirm.cancelLabel}
          onConfirm={() => void act()}
        />
      ) : (
        <button
          type="button"
          className={BUTTON_CLASS[variant]}
          disabled={pending}
          onClick={() => void act()}
        >
          {label}
        </button>
      )}
      <ErrorText message={error} />
    </>
  );
}
