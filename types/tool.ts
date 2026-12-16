import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

/** A listing as the browse and "My listings" pages receive it. */
export type ToolView = FunctionReturnType<
  typeof api.tools.list
>["page"][number];
