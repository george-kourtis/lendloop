import type { Id } from "../_generated/dataModel";
import {
  LOAN_EVENTS,
  REMINDER_TYPES,
  type AutomationKind,
  type LoanEvent,
  type ReminderType,
} from "./constants";

/**
 * Idempotency keys for automationEvents. One row per key, so retries and
 * replays update the same row instead of creating new ones.
 */

/** One notification per loan per event, e.g. "notify:<loanId>:loan.approved". */
export function notifyKey(loanId: Id<"loans">, event: LoanEvent): string {
  return `notify:${loanId}:${event}`;
}

/**
 * Overdue reminders go out once per loan per UTC day
 * ("overdue:<loanId>:2026-12-04"); every other reminder once per loan
 * ("due_soon:<loanId>").
 */
export function reminderKey(
  type: ReminderType,
  loanId: Id<"loans">,
  today: string,
): string {
  return type === "overdue"
    ? `overdue:${loanId}:${today}`
    : `${type}:${loanId}`;
}

/** The automationEvents kind each reminder type is recorded as. */
export const REMINDER_KIND: Record<ReminderType, AutomationKind> = {
  overdue: "overdue_reminder",
  due_soon: "due_soon_reminder",
  pickup: "pickup_reminder",
  pickup_owner: "pickup_reminder",
  nudge: "pending_nudge",
  overdue_owner: "overdue_owner_alert",
};

/** True when `key` is a notification key that belongs to `loanId`. */
export function isNotifyKeyFor(key: string, loanId: Id<"loans">): boolean {
  const prefix = `notify:${loanId}:`;
  return key.startsWith(prefix) && isLoanEvent(key.slice(prefix.length));
}

/**
 * The reminder type of `key` if it is a well-formed reminder key that
 * belongs to `loanId`, else undefined. The type (and so the recorded kind)
 * comes from our own key format, never from a field the caller sends.
 */
export function reminderTypeOf(
  key: string,
  loanId: Id<"loans">,
): ReminderType | undefined {
  const [type, id, date, ...extra] = key.split(":");
  if (!isReminderType(type) || id !== loanId || extra.length > 0) return;
  if (type === "overdue") {
    return date !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? type
      : undefined;
  }
  return date === undefined ? type : undefined;
}

/** The event a notification key is for, e.g. "loan.approved". */
export function eventFromNotifyKey(key: string): LoanEvent | undefined {
  const event = key.split(":")[2];
  return isLoanEvent(event) ? event : undefined;
}

function isLoanEvent(value: string | undefined): value is LoanEvent {
  return (LOAN_EVENTS as readonly string[]).includes(value ?? "");
}

function isReminderType(value: string | undefined): value is ReminderType {
  return (REMINDER_TYPES as readonly string[]).includes(value ?? "");
}
