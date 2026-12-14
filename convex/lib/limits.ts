import { env } from "../_generated/server";
import {
  HOURLY_LIMIT_CEILING,
  MAX_LISTINGS_PER_HOUR,
  MAX_REQUEST_EMAILS_PER_LENDER_HOUR,
  MAX_REQUESTS_PER_HOUR,
} from "./constants";

/**
 * An hourly limit from an env override: a whole number from 1 to
 * HOURLY_LIMIT_CEILING. Anything else (unset, empty, 0, "ten", 1.5, too big)
 * keeps the default, so a typo can't switch a limit off.
 */
export function hourlyLimit(raw: string | undefined, fallback: number) {
  const value = raw?.trim() ?? "";
  if (!/^\d+$/.test(value)) return fallback;
  const n = Number(value);
  return n >= 1 && n <= HOURLY_LIMIT_CEILING ? n : fallback;
}

/** New listings one person may create per hour. */
export function listingsPerHour() {
  return hourlyLimit(env.LENDLOOP_MAX_LISTINGS_PER_HOUR, MAX_LISTINGS_PER_HOUR);
}

/** Borrow requests one person may send per hour (each emails a lender). */
export function requestsPerHour() {
  return hourlyLimit(env.LENDLOOP_MAX_REQUESTS_PER_HOUR, MAX_REQUESTS_PER_HOUR);
}

/** New-request emails one lender gets per hour, from all borrowers. */
export function requestEmailsPerLenderHour() {
  return hourlyLimit(
    env.LENDLOOP_MAX_REQUEST_EMAILS_PER_LENDER_HOUR,
    MAX_REQUEST_EMAILS_PER_LENDER_HOUR,
  );
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * True when `newestFirst` holds `limit` rows and even the oldest of them is
 * under an hour old: one more would go over an hourly limit. Callers read
 * the newest `limit` rows (`.take(limit)`), so the check stays bounded.
 */
export function fullWithinHour(
  newestFirst: { _creationTime: number }[],
  limit: number,
  now: number = Date.now(),
): boolean {
  const oldest = newestFirst.at(-1);
  return (
    newestFirst.length >= limit &&
    oldest !== undefined &&
    oldest._creationTime > now - HOUR_MS
  );
}
