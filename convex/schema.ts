import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  activityActorValidator,
  activityCategoryValidator,
  activityTypeValidator,
  automationFailureValidator,
  automationKindValidator,
  automationStatusValidator,
  categoryValidator,
  closedReasonValidator,
  conditionValidator,
  counterNameValidator,
  loanStatusValidator,
} from "./lib/constants";

export default defineSchema({
  // One row per Clerk user, created by `users.store` on first sign-in.
  // The role itself is NOT stored here: it is read from the Clerk JWT on every
  // request, so Clerk public metadata is the single source of truth.
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.string(),
    isTrustedLender: v.boolean(),
    // "name email", for the admin member search (one search field per index).
    // Optional because rows created before it existed get it from the
    // admin backfill (admin.backfill).
    searchText: v.optional(v.string()),
  })
    .index("by_token", ["tokenIdentifier"])
    // Admin member list: sorted by name, optionally only Trusted Lenders.
    .index("by_name", ["name"])
    // Not redundant with by_trusted_name: "newest first" needs creation order.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_trusted", ["isTrustedLender"])
    .index("by_trusted_name", ["isTrustedLender", "name"])
    .searchIndex("search_text", {
      searchField: "searchText",
      filterFields: ["isTrustedLender"],
    }),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
    // Soft delete keeps loan history readable after a listing is removed.
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
  })
    // Not redundant with by_owner_removedAt: keeps creation order across
    // active and removed listings (rate limit, admin "all").
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_owner", ["ownerId"])
    // An owner's active (or removed) listings, newest first.
    .index("by_owner_removedAt", ["ownerId", "removedAt"])
    // Browse lists page through active listings only (removedAt unset), so
    // removed ones never take up a page.
    // Not redundant with by_removedAt_name: keeps creation order.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_removedAt", ["removedAt"])
    .index("by_category_removedAt", ["category", "removedAt"])
    // Admin listings sorted by name (all, or active only).
    .index("by_name", ["name"])
    .index("by_removedAt_name", ["removedAt", "name"])
    // Admin listing search, and the name search on All tools (active
    // listings, optionally in one category).
    .searchIndex("search_name", {
      searchField: "name",
      filterFields: ["category", "removedAt"],
    }),

  // A loan starts life as a borrow request (status "pending").
  loans: defineTable({
    toolId: v.id("tools"),
    // Copied from the tool so "incoming requests" is a single index lookup.
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    // Calendar dates in UTC, "YYYY-MM-DD", both inclusive.
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatusValidator,
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
    // Who marked it returned: the lender, or an admin closing it for them.
    // Unset on loans returned before admins could close loans (the lender).
    returnedBy: v.optional(v.id("users")),
    // Set when the system closed the loan (see CLOSED_REASONS).
    closedReason: v.optional(closedReasonValidator),
  })
    // Not redundant with by_tool_status_borrower: a tool's loans in one
    // status, any borrower (availability, overlaps, removing a listing).
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_tool_status", ["toolId", "status"])
    // A borrower's pending request for a tool (one per borrower per tool).
    .index("by_tool_status_borrower", ["toolId", "status", "borrowerId"])
    // Not redundant with by_borrower_status: the history tab and the hourly
    // request limit need every status, newest first.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_borrower", ["borrowerId"])
    // My requests in one status (the waiting and active tabs, their counts).
    .index("by_borrower_status", ["borrowerId", "status"])
    // Not redundant with by_owner_status: the Incoming history tab needs
    // every status, newest first.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_owner", ["ownerId"])
    // Incoming loans in one status (the waiting and active tabs, their
    // counts, the nav badge).
    .index("by_owner_status", ["ownerId", "status"])
    .index("by_status_endDate", ["status", "endDate"])
    // Loans starting on a given day (pickup reminders).
    .index("by_status_startDate", ["status", "startDate"])
    // Loans closed recently (expired requests in the admin digest).
    .index("by_status_decidedAt", ["status", "decidedAt"])
    // Admin loan list: by status (newest first) and by start date.
    // Not redundant with by_status_endDate: "newest first" needs creation order.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_status", ["status"])
    .index("by_startDate", ["startDate"]),

  // Audit trail of automation (n8n) activity per loan, shown in the UI.
  automationEvents: defineTable({
    loanId: v.id("loans"),
    kind: automationKindValidator,
    // queued -> sent | failed. "sent" is final: later writes never downgrade it.
    status: automationStatusValidator,
    // Unique per logical action, e.g. "overdue:<loanId>:2026-12-04".
    // Writes with a known key update that row, so retries are safe.
    idempotencyKey: v.string(),
    attempts: v.number(),
    // A fixed failure code (never raw error text: both parties see it).
    failure: v.optional(automationFailureValidator),
    // Reminders only: the n8n run (execution id) that claimed this row. A
    // retry of that run's fetch gets it back, so a lost response loses
    // nothing; any other run skips it while the claim is fresh.
    claimId: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_idempotencyKey", ["idempotencyKey"])
    .index("by_loan", ["loanId"])
    // Finds stalled notifications to re-send (see automation.redrive).
    .index("by_kind_status_updatedAt", ["kind", "status", "updatedAt"]),

  // Admin activity log: read-only history of moderation, listings, loan
  // decisions and automation runs. Written next to the change it describes
  // (see lib/activity.ts); older history comes from admin.backfill.
  activityLog: defineTable({
    type: activityTypeValidator,
    category: activityCategoryValidator,
    // "user"/"admin": actorId is set. "system"/"automation": no person.
    actor: activityActorValidator,
    actorId: v.optional(v.id("users")),
    toolId: v.optional(v.id("tools")),
    loanId: v.optional(v.id("loans")),
    // The member the entry is about, when not the actor (badge changes).
    subjectId: v.optional(v.id("users")),
    // Short machine-readable detail, e.g. the email event or failure code.
    detail: v.optional(v.string()),
    // Automation runs that failed: the fixed failure code.
    failure: v.optional(automationFailureValidator),
    at: v.number(),
    // One entry per logical event, e.g. "listing_created:<toolId>", so the
    // backfill and retried writes never log the same thing twice.
    key: v.string(),
  })
    .index("by_key", ["key"])
    .index("by_at", ["at"])
    .index("by_category_at", ["category", "at"])
    .index("by_tool_at", ["toolId", "at"])
    .index("by_loan_at", ["loanId", "at"])
    .index("by_actor_at", ["actorId", "at"]),

  // Running totals for the admin pages: Convex has no cheap count(), so
  // they're kept up to date by the mutations that add or remove rows.
  // admin.backfill recounts them from scratch.
  counters: defineTable({
    name: counterNameValidator,
    value: v.number(),
  }).index("by_name", ["name"]),
});
