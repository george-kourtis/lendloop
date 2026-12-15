/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as adminDigest from "../adminDigest.js";
import type * as automation from "../automation.js";
import type * as automationReports from "../automationReports.js";
import type * as crons from "../crons.js";
import type * as demo from "../demo.js";
import type * as http from "../http.js";
import type * as lib_activity from "../lib/activity.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_automationEvents from "../lib/automationEvents.js";
import type * as lib_backfill from "../lib/backfill.js";
import type * as lib_constants from "../lib/constants.js";
import type * as lib_counters from "../lib/counters.js";
import type * as lib_dates from "../lib/dates.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_hmac from "../lib/hmac.js";
import type * as lib_keys from "../lib/keys.js";
import type * as lib_limits from "../lib/limits.js";
import type * as lib_loanView from "../lib/loanView.js";
import type * as lib_loans from "../lib/loans.js";
import type * as lib_pagination from "../lib/pagination.js";
import type * as lib_permissions from "../lib/permissions.js";
import type * as lib_text from "../lib/text.js";
import type * as lib_today from "../lib/today.js";
import type * as lib_tools from "../lib/tools.js";
import type * as loans from "../loans.js";
import type * as reminders from "../reminders.js";
import type * as tools from "../tools.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  adminDigest: typeof adminDigest;
  automation: typeof automation;
  automationReports: typeof automationReports;
  crons: typeof crons;
  demo: typeof demo;
  http: typeof http;
  "lib/activity": typeof lib_activity;
  "lib/auth": typeof lib_auth;
  "lib/automationEvents": typeof lib_automationEvents;
  "lib/backfill": typeof lib_backfill;
  "lib/constants": typeof lib_constants;
  "lib/counters": typeof lib_counters;
  "lib/dates": typeof lib_dates;
  "lib/errors": typeof lib_errors;
  "lib/hmac": typeof lib_hmac;
  "lib/keys": typeof lib_keys;
  "lib/limits": typeof lib_limits;
  "lib/loanView": typeof lib_loanView;
  "lib/loans": typeof lib_loans;
  "lib/pagination": typeof lib_pagination;
  "lib/permissions": typeof lib_permissions;
  "lib/text": typeof lib_text;
  "lib/today": typeof lib_today;
  "lib/tools": typeof lib_tools;
  loans: typeof loans;
  reminders: typeof reminders;
  tools: typeof tools;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
