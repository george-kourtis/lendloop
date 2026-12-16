"use client";

import { timeAgo } from "@/lib/format";
import { useNow } from "@/hooks/useNow";
import type {
  AutomationFailure,
  LoanEvent,
  MemberFailure,
  ReminderType,
} from "@/convex/lib/constants";
import type { LoanPerspective, LoanView } from "@/types/loan";

type Activity = LoanView["activity"][number];

// Typed by the server's own unions: adding an event or failure code
// without a label is a compile error, not "undefined" on screen.
export const EMAIL_LABEL: Record<LoanEvent, string> = {
  "loan.requested": "Request email",
  "loan.approved": "Approval email",
  "loan.declined": "Decline email",
  "loan.cancelled": "Cancellation email",
  "loan.withdrawn": "Lender cancellation email",
  "loan.returned": "Return email",
  "loan.expired": "Expiry email to the borrower",
  "loan.expired_owner": "Expiry email to the lender",
};

// Reminders from the daily workflow. "Lender" ones went to the owner.
export const REMINDER_LABEL: Record<ReminderType, string> = {
  overdue: "Overdue reminder",
  due_soon: "Return reminder",
  pickup: "Pickup reminder",
  pickup_owner: "Hand-over reminder to the lender",
  nudge: "Reminder to the lender to answer",
  overdue_owner: "Overdue notice to the lender",
};

// Failure codes come from the server (AUTOMATION_FAILURES); raw error text is
// never stored. Admins see these; members see MEMBER_FAILURE_LABEL.
export const FAILURE_LABEL: Record<AutomationFailure, string> = {
  not_configured: "notifications aren't set up",
  n8n_unreachable: "couldn't reach the notification service",
  n8n_rejected: "the notification service refused it",
  n8n_error: "the notification service had an error",
  email_failed: "the email couldn't be delivered",
  no_report: "the notification service never confirmed it",
};

// A member sees the emails sent to them (and a lender, the reminders sent to
// their borrower), so these name the email without saying who got it.
const MEMBER_EMAIL_LABEL: Record<LoanEvent, string> = {
  ...EMAIL_LABEL,
  "loan.withdrawn": "Cancellation email",
  "loan.expired": "Expiry email",
  "loan.expired_owner": "Expiry email",
};
const MEMBER_REMINDER_LABEL: Record<ReminderType, string> = {
  ...REMINDER_LABEL,
  pickup_owner: "Hand-over reminder",
  nudge: "Reminder to answer",
  overdue_owner: "Overdue notice",
};
// Members get "email_failed" (a bounce) or "not_sent" (anything else).
const SHOWN_FAILURE_LABEL: Record<AutomationFailure | MemberFailure, string> = {
  ...FAILURE_LABEL,
  not_sent: "it couldn't be sent",
};

/**
 * e.g. "Approval email sent 2 minutes ago" or "… failed (reason)". Admins
 * also see who it went to, unless the label already says so, and a lender
 * sees which reminders went to the borrower.
 */
function activityText(
  a: Activity,
  perspective: LoanPerspective,
  now: number,
): string {
  const admin = perspective === "admin";
  const what = a.reminder
    ? (admin ? REMINDER_LABEL : MEMBER_REMINDER_LABEL)[a.reminder]
    : a.event
      ? (admin ? EMAIL_LABEL : MEMBER_EMAIL_LABEL)[a.event]
      : "Notification";
  const to =
    a.to && a.to !== perspective && !what.includes(" to the ")
      ? ` to the ${a.to}`
      : "";
  const reason =
    a.status === "failed" && a.failure
      ? ` (${SHOWN_FAILURE_LABEL[a.failure]})`
      : a.status === "skipped"
        ? " (the request had changed)"
        : "";
  return `${what}${to} ${a.status} ${timeAgo(a.at, now)}${reason}`;
}

/**
 * The loan's automation (n8n) activity, shown at the bottom of its card: the
 * emails sent to you, or for an admin, every email on the loan.
 */
export function LoanActivity({
  activity,
  perspective,
}: {
  activity: Activity[];
  perspective: LoanPerspective;
}) {
  const now = useNow();
  if (activity.length === 0) return null;

  return (
    <div className="mt-3 border-t border-sand-100 pt-2">
      <h4 className="sr-only">
        {perspective === "borrower"
          ? "Emails to you"
          : "Emails about this loan"}
      </h4>
      <ul className="space-y-0.5 text-xs text-sand-500">
        {activity.map((a) => (
          <li key={`${a.kind}-${a.event ?? a.reminder ?? ""}-${a.at}`}>
            <span aria-hidden="true">
              {a.status === "failed" ? "⚠︎ " : "✉︎ "}
            </span>
            {activityText(a, perspective, now)}
          </li>
        ))}
      </ul>
    </div>
  );
}
