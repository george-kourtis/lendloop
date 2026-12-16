"use client";

import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useMutationState } from "@/hooks/useMutationState";
import { ErrorText } from "@/components/ui/ErrorText";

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

  return (
    <div className="shrink-0 text-right">
      <button
        type="button"
        className="btn-secondary text-xs"
        disabled={pending}
        aria-pressed={trusted}
        aria-label={`${trusted ? "Remove" : "Mark"} ${name} as Trusted Lender`}
        onClick={() => void run({ userId, trusted: !trusted })}
      >
        {trusted ? "Remove badge" : "Mark trusted"}
      </button>
      <ErrorText message={error} />
    </div>
  );
}
