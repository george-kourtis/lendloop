import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Safety net for notifications the normal retries can't recover
// (see automation.redrive).
crons.interval(
  "re-send stalled notifications",
  { minutes: 15 },
  internal.automation.redrive,
);

// Closes reminder claims n8n never reported on, so a loan doesn't show
// "queued" forever (see reminders.closeStaleReminderClaims).
crons.interval(
  "close stale reminder claims",
  { minutes: 15 },
  internal.reminders.closeStaleReminderClaims,
);

// Closes requests nobody answered before their start date (loans.expire).
// 12:07 UTC is past midnight everywhere (UTC-12 to UTC+14), so the start
// date has passed for every member when a request is closed.
crons.daily(
  "expire unanswered requests",
  { hourUTC: 12, minuteUTC: 7 },
  internal.loans.expire,
);

export default crons;
