import { v } from "convex/values";
import { isIsoDate, todayUtc } from "./dates";
import { fail } from "./errors";

/**
 * Loan dates are calendar dates ("YYYY-MM-DD") with no timezone: "the drill
 * from the 4th to the 6th" means the same days to both neighbours. What
 * "today" is depends on where the member is, so the app sends their own
 * date (from the device clock) with every query and loan action that
 * depends on it. Jobs that run on their own (expiry, reminders, the digest)
 * use UTC.
 */

const HOUR_MS = 60 * 60 * 1000;

/**
 * Whether `date` is today somewhere on Earth at `now`. Timezones run from
 * UTC-12 to UTC+14, so the dates in use at any moment run from the UTC date
 * 12 hours ago to the UTC date 14 hours ahead: two dates for most of the
 * day, three between 10:00 and 12:00 UTC. (A fixed "UTC date ± 1 day"
 * would also accept yesterday at 20:00 UTC, when it is yesterday nowhere.)
 */
export function isTodaySomewhere(date: string, now: number): boolean {
  return (
    isIsoDate(date) &&
    date >= todayUtc(now - 12 * HOUR_MS) &&
    date <= todayUtc(now + 14 * HOUR_MS)
  );
}

/** The viewer's date, for queries (availability, overdue, expired). */
export const todayArg = v.string();

/**
 * The date a query works with. Convex caches query results until the data
 * they read changes, which is why `today` is an argument (a new day is a
 * new query) rather than read from the clock. Signed-in members already see
 * every tool's booked dates, so any real date is fine for their queries.
 */
export function checkToday(today: string): string {
  if (!isIsoDate(today)) fail("INVALID", "Invalid date.");
  return today;
}

/**
 * The date for the signed-out landing page, which must not say which tools
 * are booked on other days: a date that isn't today anywhere falls back to
 * the UTC date. This reads the clock in a query, which Convex discourages
 * (the result is cached, and is refreshed more often); here it only bounds
 * the argument. Falling back rather than failing matters: a cached error
 * could be served later, once that date has become real. The worst case is
 * a list one day off until the next write to the tables it read.
 */
export function publicToday(today: string, now: number = Date.now()): string {
  checkToday(today);
  return isTodaySomewhere(today, now) ? today : todayUtc(now);
}

/** The member's date, sent with loan actions (optional: UTC without it). */
export const memberTodayArg = v.optional(todayArg);

/**
 * The day a member's action happens on: their own date, if it is today
 * somewhere on Earth right now. Anything else is a wrong clock or a crafted
 * call, and refused, so nobody can book a day that has passed everywhere or
 * call a started loan "upcoming". (A member can still pick another real
 * timezone's date; ruling that out would need a stored timezone.) Callers
 * without one (scripts, tests) get the UTC date.
 */
export function memberToday(
  clientToday: string | undefined,
  now: number = Date.now(),
): string {
  if (clientToday === undefined) return todayUtc(now);
  if (!isTodaySomewhere(clientToday, now)) {
    fail(
      "INVALID",
      "Your device's date looks wrong. Check its clock and try again.",
    );
  }
  return clientToday;
}
