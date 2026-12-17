"use client";

import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useMutationState } from "@/hooks/useMutationState";
import { useAnnounce } from "@/hooks/useAnnounce";
import { ErrorText } from "@/components/ui/ErrorText";

/**
 * Grants or removes the Trusted Lender badge. The button says what it will
 * do ("Remove badge"), so it isn't also a pressed/unpressed toggle (that
 * would be read as "Remove …, pressed"). aria-disabled keeps focus on it
 * while saving, and the result is announced: with "Trusted only" on, the
 * row may disappear.
 */
export function TrustedToggle({
  userId,
  trusted,
  name,
}: {
  userId: Id<"users">;
  trusted: boolean;
  name: string;
}) {
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { run, pending, error } = useMutationState(setTrusted);
  const announce = useAnnounce();

  async function toggle() {
    if (pending) return;
    if (await run({ userId, trusted: !trusted })) {
      announce(
        trusted
          ? `${name} is no longer a Trusted Lender.`
          : `${name} is now a Trusted Lender.`,
      );
    }
  }

  return (
    <div className="shrink-0 text-right">
      <button
        type="button"
        className="btn-secondary text-xs"
        aria-disabled={pending}
        aria-label={`${trusted ? "Remove" : "Mark"} ${name} as Trusted Lender`}
        onClick={() => void toggle()}
      >
        {trusted ? "Remove badge" : "Mark trusted"}
      </button>
      <ErrorText message={error} />
    </div>
  );
}
