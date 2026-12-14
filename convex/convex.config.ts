import { defineApp } from "convex/server";
import { v } from "convex/values";

/**
 * Environment variables the backend reads, set with `npx convex env set`
 * (see README "Environment variables"). Declaring them gives code a
 * typed `env` object instead of untyped `process.env` lookups. They are
 * optional so a missing value is handled by the code that uses it (e.g. the
 * n8n webhook logs that it isn't configured).
 */
const app = defineApp({
  env: {
    CLERK_JWT_ISSUER_DOMAIN: v.optional(v.string()),
    LENDLOOP_N8N_WEBHOOK_URL: v.optional(v.string()),
    LENDLOOP_N8N_WEBHOOK_SECRET: v.optional(v.string()),
    LENDLOOP_CONVEX_AUTOMATION_SECRET: v.optional(v.string()),
    // Optional overrides of the hourly abuse limits (lib/limits.ts), e.g.
    // raised on a local deployment so end-to-end runs don't hit them.
    LENDLOOP_MAX_LISTINGS_PER_HOUR: v.optional(v.string()),
    LENDLOOP_MAX_REQUESTS_PER_HOUR: v.optional(v.string()),
    LENDLOOP_MAX_REQUEST_EMAILS_PER_LENDER_HOUR: v.optional(v.string()),
  },
});

export default app;
