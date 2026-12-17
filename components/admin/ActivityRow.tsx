import Link from "next/link";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type {
  ActivityCategory,
  LoanEvent,
  ReminderType,
} from "@/convex/lib/constants";
import { formatDateTime, timeAgo } from "@/lib/format";
import { Badge } from "@/components/ui/Badge";
import type { Tone } from "@/types/ui";
import {
  EMAIL_LABEL,
  FAILURE_LABEL,
  REMINDER_LABEL,
} from "@/components/loans/LoanActivity";

export type ActivityView = FunctionReturnType<
  typeof api.admin.activity
>["page"][number];

export const CATEGORY_LABEL: Record<ActivityCategory, string> = {
  listings: "Listings",
  loans: "Loans",
  admin: "Admin",
  automation: "Automation",
};

const CATEGORY_TONE: Record<ActivityCategory, Tone> = {
  listings: "green",
  loans: "blue",
  admin: "red",
  automation: "stone",
};

function emailLabel(detail: string | undefined) {
  if (!detail) return "Notification";
  if (detail in EMAIL_LABEL) return EMAIL_LABEL[detail as LoanEvent];
  if (detail in REMINDER_LABEL) return REMINDER_LABEL[detail as ReminderType];
  return "Notification";
}

/** One read-only log entry, written as a sentence. */
export function ActivityRow({ e, now }: { e: ActivityView; now: number }) {
  const actor =
    e.actor.kind === "system" || e.actor.kind === "automation" ? (
      <span className="font-medium">{e.actor.name}</span>
    ) : (
      <Link
        href={`/admin/members?q=${e.actor._id}`}
        className="font-medium text-accent underline"
      >
        {e.actor.name}
      </Link>
    );
  const tool = e.tool ? (
    <Link
      href={`/admin/listings?q=${e.tool._id}`}
      className="font-medium text-accent underline"
    >
      {e.tool.name}
    </Link>
  ) : (
    <span>a listing</span>
  );
  const subject = e.subject ? (
    <Link
      href={`/admin/members?q=${e.subject._id}`}
      className="font-medium text-accent underline"
    >
      {e.subject.name}
    </Link>
  ) : (
    <span>a member</span>
  );

  let sentence;
  switch (e.type) {
    case "listing_created":
      sentence = (
        <>
          {actor} listed {tool}
        </>
      );
      break;
    case "listing_deleted":
      sentence = (
        <>
          {actor} deleted their listing {tool}
        </>
      );
      break;
    case "listing_removed":
      sentence = (
        <>
          {actor} removed {tool}, listed by {subject}
        </>
      );
      break;
    case "badge_granted":
      sentence = (
        <>
          {actor} marked {subject} as a Trusted Lender
        </>
      );
      break;
    case "badge_revoked":
      sentence = (
        <>
          {actor} removed the Trusted Lender badge from {subject}
        </>
      );
      break;
    case "loan_requested":
      sentence = (
        <>
          {actor} asked to borrow {tool}
        </>
      );
      break;
    case "loan_cancelled":
      sentence = (
        <>
          {actor} cancelled their request for {tool}
        </>
      );
      break;
    case "loan_withdrawn":
      sentence = (
        <>
          {actor} cancelled an approved loan of {tool} before it started
        </>
      );
      break;
    case "loan_returned":
      sentence = (
        <>
          {actor} marked {tool} returned
          {e.subject && <> for its lender, {subject}</>}
        </>
      );
      break;
    case "loan_listing_removed":
      sentence = (
        <>
          {actor} cancelled a request for {tool} because the listing was removed
        </>
      );
      break;
    case "loan_approved":
      sentence = (
        <>
          {actor} approved a request for {tool}
        </>
      );
      break;
    case "loan_declined":
      sentence = (
        <>
          {actor} declined a request for {tool}
        </>
      );
      break;
    case "loan_auto_declined":
      sentence = (
        <>
          {actor} declined a request for {tool}: another request for those dates
          was approved
        </>
      );
      break;
    case "loan_expired":
      sentence = (
        <>
          {actor} closed an unanswered request for {tool} after its start date
          passed
        </>
      );
      break;
    case "automation_sent":
    case "automation_failed":
    case "automation_skipped": {
      const outcome =
        e.type === "automation_sent"
          ? "sent"
          : e.type === "automation_failed"
            ? `failed${e.failure ? ` (${FAILURE_LABEL[e.failure]})` : ""}`
            : "skipped (the loan had moved on)";
      sentence = (
        <>
          {/* No "Automation:" prefix: the badge beside it says so. */}
          {emailLabel(e.detail)} for {tool} {outcome}
        </>
      );
      break;
    }
  }

  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 p-4">
      <Badge
        tone={
          e.type === "automation_failed" ? "red" : CATEGORY_TONE[e.category]
        }
      >
        {CATEGORY_LABEL[e.category]}
      </Badge>
      <div className="min-w-0 flex-1">
        <p className="text-sm wrap-anywhere">{sentence}</p>
        <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-sand-500">
          <time
            dateTime={new Date(e.at).toISOString()}
            title={timeAgo(e.at, now)}
          >
            {formatDateTime(e.at)}
          </time>
          {e.loanId && (
            <Link
              href={`/admin/loans?q=${e.loanId}`}
              className="text-accent underline"
            >
              View loan
            </Link>
          )}
        </p>
      </div>
    </li>
  );
}
