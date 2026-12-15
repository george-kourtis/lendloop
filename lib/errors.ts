import { ConvexError } from "convex/values";

/** User-facing message from a failed Convex call. */
export function errorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    if (typeof data === "string") return data;
    if (
      typeof data === "object" &&
      data !== null &&
      "message" in data &&
      typeof data.message === "string" &&
      data.message
    )
      return data.message;
  }
  return "Something went wrong. Please try again.";
}
