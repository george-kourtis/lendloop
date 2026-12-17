"use client";

import { useEffect, useId, useRef, useState, type SubmitEvent } from "react";
import type { Doc } from "@/convex/_generated/dataModel";
import {
  LIMITS,
  TOOL_CATEGORIES,
  TOOL_CONDITIONS,
} from "@/convex/lib/constants";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@/lib/format";
import { useMutationState } from "@/hooks/useMutationState";
import { ErrorText } from "@/components/ui/ErrorText";

export type ToolFormValues = Pick<
  Doc<"tools">,
  "name" | "category" | "condition" | "description"
>;

const EMPTY: ToolFormValues = {
  name: "",
  category: "power_tools",
  condition: "good",
  description: "",
};

/** Create/edit form for a listing. Validation is repeated on the server. */
export function ToolForm({
  title,
  initial = EMPTY,
  submitLabel,
  onSubmit,
  onCancel,
  focusOnMount = false,
  successMessage,
  asCard = false,
  labelledBy,
  onPendingChange,
}: {
  /** Heading shown above the fields. Omit it when the form sits under a
   * heading of its own, and pass that heading's id as `labelledBy`. */
  title?: string;
  initial?: ToolFormValues;
  submitLabel: string;
  onSubmit: (values: ToolFormValues) => Promise<unknown>;
  onCancel?: () => void;
  /** Focus the name field when the form appears (e.g. it replaced a card). */
  focusOnMount?: boolean;
  /** Announced after a successful submit, e.g. "Ladder is listed." */
  successMessage?: (values: ToolFormValues) => string;
  /** Wrap the form in a card (when it isn't inside one already). */
  asCard?: boolean;
  /** Id of an outside heading that names the form (when there's no title). */
  labelledBy?: string;
  /** Lets the containing panel keep its own dismissal controls in sync. */
  onPendingChange?: (pending: boolean) => void;
}) {
  const id = useId();
  const [values, setValues] = useState(initial);
  const { run, pending, error } = useMutationState(onSubmit);

  // Bumped after a successful "create" to remount the form. A fresh form has
  // no "user interacted" state, so the now-empty required field doesn't match
  // :user-invalid and turn red. (Edit forms close on success instead.)
  const [formKey, setFormKey] = useState(0);
  const [done, setDone] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof ToolFormValues>(
    key: K,
    value: ToolFormValues[K],
  ) => {
    if (!pending) setValues((v) => ({ ...v, [key]: value }));
  };

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (pending) return;
    setDone(null);
    onPendingChange?.(true);
    try {
      if (await run(values)) {
        if (successMessage) setDone(successMessage(values));
        setValues(initial);
        setFormKey((k) => k + 1);
      }
    } finally {
      onPendingChange?.(false);
    }
  }

  useEffect(() => {
    if (focusOnMount) nameRef.current?.focus();
  }, [focusOnMount]);
  // After a successful "create" the form is rebuilt and the submit button
  // that had focus is gone: start the next listing at the name field.
  useEffect(() => {
    if (formKey > 0) nameRef.current?.focus();
  }, [formKey]);

  return (
    <div className={`space-y-4 px-1 ${asCard ? "card" : ""}`}>
      <form
        key={formKey}
        onSubmit={handleSubmit}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          if (pending) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          onCancel?.();
        }}
        aria-busy={pending}
        aria-labelledby={title ? `${id}-title` : labelledBy}
        className="space-y-4"
      >
        {title && (
          <h2 id={`${id}-title`} className="font-semibold wrap-anywhere">
            {title}
          </h2>
        )}
        <div>
          <label htmlFor={`${id}-name`} className="field-label">
            Name <span aria-hidden="true">*</span>
          </label>
          <input
            id={`${id}-name`}
            ref={nameRef}
            name="name"
            className="field-control"
            required
            readOnly={pending}
            maxLength={LIMITS.toolName}
            value={values.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="e.g. Cordless drill"
            autoComplete="off"
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-category`} className="field-label">
              Category
            </label>
            <select
              id={`${id}-category`}
              name="category"
              aria-disabled={pending}
              className="field-control"
              value={values.category}
              onChange={(e) =>
                set("category", e.target.value as ToolFormValues["category"])
              }
            >
              {TOOL_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-condition`} className="field-label">
              Condition
            </label>
            <select
              id={`${id}-condition`}
              name="condition"
              aria-disabled={pending}
              className="field-control"
              value={values.condition}
              onChange={(e) =>
                set("condition", e.target.value as ToolFormValues["condition"])
              }
            >
              {TOOL_CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {CONDITION_LABELS[c]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-description`} className="field-label">
            Short description
          </label>
          <textarea
            id={`${id}-description`}
            name="description"
            readOnly={pending}
            className="field-control"
            rows={3}
            maxLength={LIMITS.description}
            aria-describedby={`${id}-description-hint`}
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
          />
          <p
            id={`${id}-description-hint`}
            className="mt-1 text-xs text-sand-500"
          >
            Up to {LIMITS.description} characters. Visible to signed-in
            neighbours.
          </p>
        </div>
        <ErrorText message={error} />
        <div className="flex gap-2">
          {/* aria-disabled, not disabled, while saving: a disabled button
            drops keyboard focus to the page, and Escape must still reach
            this form to be ignored. Fields go read-only for the same reason. */}
          <button type="submit" className="btn-primary" aria-disabled={pending}>
            {pending ? "Saving…" : submitLabel}
          </button>
          {onCancel && (
            <button
              type="button"
              className="btn-secondary"
              aria-disabled={pending}
              onClick={() => !pending && onCancel()}
            >
              Cancel
            </button>
          )}
        </div>
      </form>
      {/* Outside the keyed form, so it stays mounted when the form resets and
        screen readers announce the change instead of a fresh element. */}
      <p
        role="status"
        className="text-sm wrap-anywhere text-moss-800 empty:hidden"
      >
        {done}
      </p>
    </div>
  );
}
