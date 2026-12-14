import { ConvexError } from "convex/values";

/**
 * Every user-facing error goes through `fail`, so errors have one shape
 * ({ code, message }) and a known set of codes. The client shows `message`
 * (see lib/errors.ts errorMessage).
 */
export type ErrorCode =
  | "UNAUTHENTICATED" // not signed in (or profile not created yet)
  | "FORBIDDEN" // signed in, but not allowed
  | "NOT_FOUND"
  | "INVALID" // bad input
  | "CONFLICT" // valid input, but the current state doesn't allow it
  | "RATE_LIMITED"; // too many actions in a short time

export function fail(code: ErrorCode, message: string): never {
  throw new ConvexError({ code, message });
}
