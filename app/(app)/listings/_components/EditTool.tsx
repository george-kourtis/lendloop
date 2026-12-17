"use client";

import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useAnnounce } from "@/hooks/useAnnounce";
import { ToolForm } from "./ToolForm";
import type { ToolView } from "@/types/tool";

export function EditTool({
  tool,
  onDone,
  onPendingChange,
}: {
  tool: ToolView;
  onDone: () => void;
  onPendingChange: (pending: boolean) => void;
}) {
  const update = useMutation(api.tools.update);
  const announce = useAnnounce();

  return (
    <ToolForm
      title={`Edit ${tool.name}`}
      submitLabel="Save changes"
      initial={{
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
      }}
      onSubmit={async (values) => {
        await update({ toolId: tool._id, ...values });
        announce(`Saved changes to ${values.name.trim()}.`);
        onDone();
      }}
      onCancel={onDone}
      onPendingChange={onPendingChange}
      focusOnMount
      asCard
    />
  );
}
