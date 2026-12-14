import type { PaginationOptions } from "convex/server";
import { MAX_PAGE_SIZE } from "./constants";

/**
 * The client picks the page size, so cap it: a crafted request for a huge
 * page would otherwise read (and for tools, look up availability for) every
 * row in one call. Other options (cursor, endCursor) pass through untouched;
 * the reactive client relies on them.
 */
export function boundedPage(opts: PaginationOptions): PaginationOptions {
  return {
    ...opts,
    numItems: Math.min(Math.max(Math.floor(opts.numItems), 1), MAX_PAGE_SIZE),
  };
}
