import type { ToolView } from "@/types/tool";

/**
 * Whether the tool has an approved loan (upcoming, in progress or overdue),
 * which locks editing (tools.update refuses it). Every such loan either has
 * started (availability "on_loan") or is still ahead (in `bookings`).
 */
export function hasApprovedLoan(tool: ToolView) {
  return tool.availability === "on_loan" || tool.bookings.length > 0;
}
