"use client";

import { useEffect, useId, useRef, useState, type SubmitEvent } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MAX_DAYS_AHEAD, MAX_LOAN_DAYS } from "@/convex/lib/constants";
import { addDays, isIsoDate } from "@/convex/lib/dates";
import { useToday } from "@/hooks/useToday";
import { useMutationState } from "@/hooks/useMutationState";
import { ErrorText } from "@/components/ui/ErrorText";

/** Picks a date range and sends a borrow request. */
export function RequestForm({
  toolId,
  toolName,
  onDone,
  onPendingChange,
}: {
  toolId: Id<"tools">;
  toolName: string;
  /** Called with true after a request was sent, false when cancelled. */
  onDone: (sent: boolean) => void;
  /** Lets the page hold other requests while this one is sending. */
  onPendingChange?: (pending: boolean) => void;
}) {
  const id = useId();
  const today = useToday();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [dayShown, setDayShown] = useState(today);
  const request = useMutation(api.loans.request);
  const { run, pending, error } = useMutationState(request);
  const startRef = useRef<HTMLInputElement>(null);

  // Left open past midnight, the form would still offer yesterday and the
  // server would refuse it: move any date that is now past up to today.
  // (Setting state during render: React's pattern for following a value.)
  if (dayShown !== today) {
    setDayShown(today);
    if (isIsoDate(startDate) && startDate < today) setStartDate(today);
    if (isIsoDate(endDate) && endDate < today) setEndDate(today);
  }

  // Native min/max guide the picker; the server re-checks everything.
  // The start field is empty (or half-typed) while being edited, so only
  // derive the end limit from a complete date: addDays would throw on "".
  const maxStart = addDays(today, MAX_DAYS_AHEAD);
  const maxEnd = isIsoDate(startDate)
    ? addDays(startDate, MAX_LOAN_DAYS - 1)
    : undefined;

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (pending) return;
    onPendingChange?.(true);
    try {
      if (await run({ toolId, startDate, endDate, today })) onDone(true);
    } finally {
      onPendingChange?.(false);
    }
  }

  // Focus the first field when the form opens (it replaces the button).
  useEffect(() => startRef.current?.focus(), []);

  return (
    <form
      onSubmit={handleSubmit}
      // While sending, the request can't be taken back: keep the form open
      // until the server answers (the borrower can cancel it afterwards).
      onKeyDown={(e) => e.key === "Escape" && !pending && onDone(false)}
      aria-busy={pending}
      aria-label={`Request to borrow ${toolName}`}
      className="mt-3 space-y-3 border-t border-line pt-3"
    >
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${id}-start`} className="field-label">
            From
          </label>
          <input
            id={`${id}-start`}
            ref={startRef}
            name="startDate"
            type="date"
            required
            readOnly={pending}
            className="field-control"
            min={today}
            max={maxStart}
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              if (endDate < e.target.value) setEndDate(e.target.value);
            }}
          />
        </div>
        <div>
          <label htmlFor={`${id}-end`} className="field-label">
            Until
          </label>
          <input
            id={`${id}-end`}
            name="endDate"
            type="date"
            required
            readOnly={pending}
            className="field-control"
            min={startDate}
            max={maxEnd}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>
      </div>
      <p className="text-xs text-sand-500">Up to {MAX_LOAN_DAYS} days.</p>
      <ErrorText message={error} />
      <div className="flex gap-2">
        {/* aria-disabled keeps focus here while sending (see ToolForm). */}
        <button type="submit" className="btn-primary" aria-disabled={pending}>
          {pending ? "Sending…" : "Send request"}
        </button>
        <button
          type="button"
          className="btn-secondary"
          aria-disabled={pending}
          onClick={() => !pending && onDone(false)}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
