import { MAX_DAYS_AHEAD, MAX_LOAN_DAYS } from "./constants";

/**
 * All loan dates are calendar dates in UTC ("YYYY-MM-DD"), inclusive on both
 * ends. Using one fixed timezone means "today" and "overdue" mean the same
 * thing in Convex, in n8n (which also runs in UTC) and in tests.
 * ISO dates compare correctly as plain strings, which keeps the logic simple.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export function todayUtc(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  // Rejects impossible dates: 2026-02-30 rolls over to March, and 2026-13-45
  // is an invalid Date (toISOString would throw a RangeError).
  const ms = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(ms) && todayUtc(ms) === value;
}

/** `isoDate` moved by `days` calendar days (negative goes back), in UTC. */
export function addDays(isoDate: string, days: number): string {
  return todayUtc(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS);
}

/** Whole days from `from` to `to` (to - from). */
export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
  );
}

/** Inclusive ranges overlap when each starts on or before the other ends. */
export function rangesOverlap(
  a: { startDate: string; endDate: string },
  b: { startDate: string; endDate: string },
): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

/** Returns a user-facing error message, or null if the range is valid. */
export function validateLoanDates(
  startDate: string,
  endDate: string,
  today: string,
): string | null {
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) {
    return "Dates must be valid calendar dates (YYYY-MM-DD).";
  }
  if (startDate < today) return "The start date cannot be in the past.";
  if (daysBetween(today, startDate) > MAX_DAYS_AHEAD) {
    return "Loans can start at most a year from today.";
  }
  if (endDate < startDate)
    return "The end date must be on or after the start date.";
  if (daysBetween(startDate, endDate) + 1 > MAX_LOAN_DAYS) {
    return `Loans can last at most ${MAX_LOAN_DAYS} days.`;
  }
  return null;
}
