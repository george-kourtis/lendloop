import { v } from "convex/values";

export const TOOL_CATEGORIES = [
  "power_tools",
  "hand_tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "other",
] as const;
export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

export const TOOL_CONDITIONS = ["new", "good", "fair", "worn"] as const;
export type ToolCondition = (typeof TOOL_CONDITIONS)[number];

export const LOAN_STATUSES = [
  "pending", // borrower asked, owner has not decided
  "approved", // owner said yes; the tool is (or will be) with the borrower
  "declined", // owner said no
  "cancelled", // borrower or lender withdrew, or the listing was removed
  "returned", // owner confirmed the tool is back
] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

/**
 * The two sides of a loan: the lender (owner of the tool) and the borrower.
 * Incoming requests is the lender's list, My requests the borrower's.
 */
export const LOAN_SIDES = ["lender", "borrower"] as const;
export type LoanSide = (typeof LOAN_SIDES)[number];

/**
 * The tabs of Incoming requests and My requests, each paginated on its own:
 * pending requests still open, approved loans, and everything closed
 * (including pending requests whose start date passed, see isExpiredRequest).
 */
export const LOAN_SECTIONS = ["waiting", "active", "history"] as const;
export type LoanSection = (typeof LOAN_SECTIONS)[number];

/** Sort orders and filters the admin lists accept (also the URL values). */
export const MEMBER_SORTS = ["newest", "oldest", "name"] as const;
export type MemberSort = (typeof MEMBER_SORTS)[number];
export const LISTING_SORTS = ["newest", "oldest", "name"] as const;
export type ListingSort = (typeof LISTING_SORTS)[number];
export const LISTING_STATUSES = ["active", "removed", "all"] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];
export const LOAN_SORTS = [
  "newest",
  "oldest",
  "start_desc",
  "start_asc",
] as const;
export type LoanSort = (typeof LOAN_SORTS)[number];
export const ACTIVITY_SORTS = ["newest", "oldest"] as const;
export type ActivitySort = (typeof ACTIVITY_SORTS)[number];

/** Events Convex sends to the n8n notification workflow. */
export const LOAN_EVENTS = [
  "loan.requested",
  "loan.approved",
  "loan.declined",
  "loan.cancelled",
  "loan.withdrawn", // to the borrower: the lender cancelled an upcoming loan
  "loan.returned",
  "loan.expired", // to the borrower: nobody answered by the start date
  "loan.expired_owner", // to the owner: the same request, from their side
] as const;
export type LoanEvent = (typeof LOAN_EVENTS)[number];

/**
 * The loan status each event describes. A notification only goes out while
 * the loan is still in that status, so a delayed retry can't send "New
 * borrow request" after the borrower already cancelled.
 */
export const EVENT_STATUS: Record<LoanEvent, LoanStatus> = {
  "loan.requested": "pending",
  "loan.approved": "approved",
  "loan.declined": "declined",
  "loan.cancelled": "cancelled",
  "loan.withdrawn": "cancelled",
  "loan.returned": "returned",
  "loan.expired": "cancelled",
  "loan.expired_owner": "cancelled",
};

/**
 * Reminders the daily n8n workflow sends (POST /automation/due-reminders).
 * Owner emails never name the borrower, and vice versa (data minimisation).
 */
export const REMINDER_TYPES = [
  "overdue", // borrower: the loan ended and the tool isn't back (daily)
  "due_soon", // borrower: the loan ends tomorrow or today
  "pickup", // borrower: the loan starts tomorrow
  "pickup_owner", // owner: their tool goes out tomorrow
  "nudge", // owner: a request has waited PENDING_NUDGE_AFTER_MS for an answer
  "overdue_owner", // owner: the loan is OVERDUE_OWNER_ALERT_DAYS+ overdue (once)
] as const;
export type ReminderType = (typeof REMINDER_TYPES)[number];

/** Who each reminder emails: loan activity is shown only to its recipient. */
export const REMINDER_RECIPIENT: Record<ReminderType, LoanSide> = {
  overdue: "borrower",
  due_soon: "borrower",
  pickup: "borrower",
  pickup_owner: "lender",
  nudge: "lender",
  overdue_owner: "lender",
};

/**
 * Days overdue before the owner is told too (the borrower is reminded daily
 * from day one). Often the tool is back and just wasn't marked returned.
 */
export const OVERDUE_OWNER_ALERT_DAYS = 3;

/** A reminder claim id: the n8n execution id the daily workflow sends. */
export const CLAIM_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** A request waits this long for an answer before its owner is nudged. */
export const PENDING_NUDGE_AFTER_MS = 48 * 60 * 60 * 1000;

/**
 * A request nobody answered by its start date expires once that date has
 * passed (loans.expire).
 * Requests that expired longer ago than this are closed without an email:
 * by then it's housekeeping, not news.
 */
export const EXPIRY_EMAIL_WINDOW_DAYS = 3;

/**
 * The daily admin digest covers this much time (it runs once a day), and
 * lists at most this many items per section; the counts are complete.
 */
export const ADMIN_DIGEST_WINDOW_MS = 24 * 60 * 60 * 1000;
export const ADMIN_DIGEST_LIST_LIMIT = 20;

/** Kinds of automation recorded per loan (automationEvents table). */
export const AUTOMATION_KINDS = [
  "request_notification",
  "overdue_reminder",
  "due_soon_reminder",
  "pickup_reminder",
  "pending_nudge",
  "overdue_owner_alert",
] as const;
export type AutomationKind = (typeof AUTOMATION_KINDS)[number];

export const AUTOMATION_STATUSES = [
  "queued", // accepted by n8n, email not confirmed yet
  "sent", // email delivered to the mail server
  "failed", // gave up; `failure` holds a short failure code
  "skipped", // not sent: the loan had moved on (e.g. a retry after a cancel)
] as const;
export type AutomationStatus = (typeof AUTOMATION_STATUSES)[number];

/**
 * Failure codes stored in automationEvents.detail. Fixed codes, never raw
 * error text: SMTP errors can contain email addresses and network errors
 * can contain internal hostnames. Admins see these codes on loan cards;
 * members see a MemberFailure instead.
 */
export const AUTOMATION_FAILURES = [
  "not_configured", // Convex has no n8n URL/secret
  "n8n_unreachable", // network error, timeout, or 404 while n8n restarts
  "n8n_rejected", // n8n answered 4xx (e.g. signature mismatch)
  "n8n_error", // n8n answered 5xx
  "email_failed", // n8n could not deliver the email
  "no_report", // n8n accepted it (or claimed a reminder) but never confirmed
] as const;
export type AutomationFailure = (typeof AUTOMATION_FAILURES)[number];

/**
 * What a member is told about a failed email to them: whether it bounced,
 * or just that it wasn't sent. The other codes describe our own services.
 */
export type MemberFailure = "email_failed" | "not_sent";

/**
 * Upper bound for the lists that aren't paginated (a member's own listings)
 * and for counts (the loan tabs, the nav badge). Every other list is
 * paginated.
 */
export const MAX_LIST_RESULTS = 200;
export const MAX_BATCH_RESULTS = 500;

/** Automation events shown on a loan card, and how many newest rows to read
 * to pick them (a retried row can be updated after a newer one was created). */
export const LOAN_ACTIVITY_SHOWN = 5;
export const LOAN_ACTIVITY_READ = 20;

/** Items per "Load more" for the paginated lists. */
export const PAGE_SIZE = {
  tools: 24,
  publicTools: 24,
  loans: 20,
  memberLoans: 10,
  members: 20,
  adminListings: 20,
  activity: 25,
} as const;

/** Server cap on numItems, whatever the client asks for. */
export const MAX_PAGE_SIZE = 100;

/**
 * How many of one tool's loans in one status a query reads (availability on
 * the tool lists, the overlap count on a request). Approved loans can't
 * overlap and are booked at most MAX_DAYS_AHEAD ahead, so a real tool stays
 * far below this. Mutations that must see every loan (booking checks,
 * approving, removing a listing) read them all.
 */
export const MAX_LOANS_PER_TOOL_READ = 400;

/** Product decision: neighbours lend for short periods. See README. */
export const MAX_LOAN_DAYS = 30;

/** How far ahead a loan can start. Keeps bookings meaningful. */
export const MAX_DAYS_AHEAD = 365;

/** Abuse guard: each request emails the lender. Per borrower, per hour. */
export const MAX_REQUESTS_PER_HOUR = 10;

/**
 * Abuse guard per lender: at most this many new-request emails an hour, from
 * all borrowers together (throwaway accounts each get their own borrower
 * limit). Further requests are still created and shown under Incoming
 * requests, without an email; the 48h nudge still covers them. Override:
 * LENDLOOP_MAX_REQUEST_EMAILS_PER_LENDER_HOUR (lib/limits.ts).
 */
export const MAX_REQUEST_EMAILS_PER_LENDER_HOUR = 10;

/**
 * A pending request withdrawn this soon after it was made cancels quietly:
 * no email to the lender, so request -> cancel -> request can't double
 * their inbox. Later cancellations, and any cancelled approved loan, are
 * emailed.
 */
export const QUIET_CANCEL_MS = 15 * 60 * 1000;

/**
 * Abuse guards for listings. Lists show the newest tools first, so without
 * a cap one account could push everyone else's tools out of view.
 */
export const MAX_ACTIVE_LISTINGS = 50;
export const MAX_LISTINGS_PER_HOUR = 10;

/**
 * Highest value the hourly limits can be raised to with
 * LENDLOOP_MAX_LISTINGS_PER_HOUR / LENDLOOP_MAX_REQUESTS_PER_HOUR (see
 * lib/limits.ts). The limit is also the size of the `.take()` that checks
 * it, so it stays bounded.
 */
export const HOURLY_LIMIT_CEILING = 1000;

/**
 * Why a loan was closed when the system did it (not the borrower/lender),
 * so the other person sees more than a bare "Declined" or "Cancelled".
 */
export const CLOSED_REASONS = [
  "dates_taken", // auto-declined: another request for those dates was approved
  "listing_removed", // cancelled: the owner or an admin removed the listing
  "expired", // cancelled: nobody answered the request by its start date
  "withdrawn", // cancelled: the lender cancelled an approved loan before it started
] as const;
export type ClosedReason = (typeof CLOSED_REASONS)[number];

/** Field limits keep documents small and the UI tidy. */
export const LIMITS = {
  toolName: 80,
  description: 500,
  displayName: 60,
  // Longer than any tool name; keeps search requests small.
  search: 100,
} as const;

export const categoryValidator = v.union(
  ...TOOL_CATEGORIES.map((c) => v.literal(c)),
);
export const conditionValidator = v.union(
  ...TOOL_CONDITIONS.map((c) => v.literal(c)),
);
export const loanStatusValidator = v.union(
  ...LOAN_STATUSES.map((s) => v.literal(s)),
);
export const loanSideValidator = v.union(
  ...LOAN_SIDES.map((s) => v.literal(s)),
);
export const loanSectionValidator = v.union(
  ...LOAN_SECTIONS.map((s) => v.literal(s)),
);
export const memberSortValidator = v.union(
  ...MEMBER_SORTS.map((s) => v.literal(s)),
);
export const listingSortValidator = v.union(
  ...LISTING_SORTS.map((s) => v.literal(s)),
);
export const listingStatusValidator = v.union(
  ...LISTING_STATUSES.map((s) => v.literal(s)),
);
export const loanSortValidator = v.union(
  ...LOAN_SORTS.map((s) => v.literal(s)),
);
export const activitySortValidator = v.union(
  ...ACTIVITY_SORTS.map((s) => v.literal(s)),
);
export const closedReasonValidator = v.union(
  ...CLOSED_REASONS.map((r) => v.literal(r)),
);
export const loanEventValidator = v.union(
  ...LOAN_EVENTS.map((e) => v.literal(e)),
);
export const automationKindValidator = v.union(
  ...AUTOMATION_KINDS.map((k) => v.literal(k)),
);
export const automationStatusValidator = v.union(
  ...AUTOMATION_STATUSES.map((s) => v.literal(s)),
);
export const automationFailureValidator = v.union(
  ...AUTOMATION_FAILURES.map((f) => v.literal(f)),
);

/**
 * Admin activity log (activityLog table). Each type belongs to one category,
 * which is what the Activity page filters by.
 */
export const ACTIVITY_TYPES = {
  listing_created: "listings", // a member listed a tool
  listing_deleted: "listings", // the owner deleted their own listing
  listing_removed: "admin", // an admin removed someone else's listing
  badge_granted: "admin", // an admin marked a member as Trusted Lender
  badge_revoked: "admin", // an admin removed the badge
  loan_requested: "loans", // a member asked to borrow a tool
  loan_cancelled: "loans", // the borrower withdrew a request or upcoming loan
  loan_withdrawn: "loans", // the lender cancelled an upcoming loan
  loan_approved: "loans", // the owner approved a request
  loan_declined: "loans", // the owner declined a request
  loan_auto_declined: "loans", // system: another request got those dates
  loan_expired: "loans", // system: nobody answered by the start date
  loan_listing_removed: "loans", // system: closed because the listing was removed
  loan_returned: "loans", // the owner marked the tool returned
  automation_sent: "automation", // n8n delivered an email
  automation_failed: "automation", // n8n gave up on an email
  automation_skipped: "automation", // not sent: the loan had moved on
} as const;
export type ActivityType = keyof typeof ACTIVITY_TYPES;

export const ACTIVITY_CATEGORIES = [
  "listings",
  "loans",
  "admin",
  "automation",
] as const;
export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number];

/**
 * Who did it. "system" is LendLoop itself (crons, auto-declines);
 * "automation" is the n8n email workflows.
 */
export const ACTIVITY_ACTORS = [
  "user",
  "admin",
  "system",
  "automation",
] as const;
export type ActivityActor = (typeof ACTIVITY_ACTORS)[number];

/** Running totals shown on the admin pages (counters table). */
export const COUNTERS = [
  "users",
  "trustedLenders",
  "tools",
  "toolsActive",
  "loans",
  "activity",
] as const;
export type CounterName = (typeof COUNTERS)[number];

export const activityTypeValidator = v.union(
  ...(Object.keys(ACTIVITY_TYPES) as ActivityType[]).map((t) => v.literal(t)),
);
export const activityCategoryValidator = v.union(
  ...ACTIVITY_CATEGORIES.map((c) => v.literal(c)),
);
export const activityActorValidator = v.union(
  ...ACTIVITY_ACTORS.map((a) => v.literal(a)),
);
export const counterNameValidator = v.union(
  ...COUNTERS.map((c) => v.literal(c)),
);
