"use client";

import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useMutationState } from "@/hooks/useMutationState";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { ErrorText } from "@/components/ui/ErrorText";
import { useAnnounce } from "@/hooks/useAnnounce";
import { useToday } from "@/hooks/useToday";
import type { ToolView } from "@/types/tool";

/**
 * Removes a listing after an inline confirmation. Owners see "Delete" and
 * can't delete a tool that is out on loan; admins moderating listings
 * (Admin > Listings) see "Remove", which asks the server to moderate.
 * Either way the server decides whether the caller is allowed.
 */
export function RemoveToolButton({
  tool,
  asAdmin = false,
}: {
  tool: Pick<ToolView, "_id" | "name">;
  asAdmin?: boolean;
}) {
  const remove = useMutation(api.tools.remove);
  const { run, pending, error } = useMutationState(remove);
  const announce = useAnnounce();
  const today = useToday();

  return (
    <>
      <ConfirmButton
        label={asAdmin ? "Remove" : "Delete"}
        variant="danger"
        disabled={pending}
        question={
          asAdmin
            ? `Remove "${tool.name}"? Open requests and upcoming loans will be cancelled, and borrowers told. A loan in progress stays open until it is marked returned.`
            : `Delete "${tool.name}"? Open requests and upcoming loans will be cancelled, and borrowers told.`
        }
        confirmLabel={asAdmin ? "Yes, remove" : "Yes, delete"}
        onConfirm={async () => {
          if (await run({ toolId: tool._id, moderate: asAdmin, today })) {
            announce(`${tool.name} ${asAdmin ? "removed" : "deleted"}.`);
          }
        }}
      />
      <ErrorText message={error} />
    </>
  );
}
