"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useToday } from "@/hooks/useToday";
import type { Id } from "@/convex/_generated/dataModel";
import { EmptyState } from "@/components/ui/EmptyState";
import { Loading } from "@/components/ui/Loading";
import { PageTitle } from "@/components/ui/PageTitle";
import { TrustedBadge } from "@/components/ui/TrustedBadge";
import { focusWhenReady } from "@/lib/focus";
import { EditTool } from "./_components/EditTool";
import { RemoveToolButton } from "@/components/tools/RemoveToolButton";
import { ToolCard } from "@/components/tools/ToolCard";
import { ToolForm } from "./_components/ToolForm";
import { hasApprovedLoan } from "./utils";

export default function ListingsPage() {
  const today = useToday();
  const tools = useQuery(api.tools.mine, { today });
  const me = useQuery(api.users.me);
  const create = useMutation(api.tools.create);
  const [editing, setEditing] = useState<Id<"tools"> | null>(null);
  const [creating, setCreating] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // "List a tool" panel: starts open for someone with no tools yet (the
  // empty state points them to it). Decided once, when the list first
  // loads, so listing the first tool doesn't snap the panel shut and hide
  // the "… is listed." message. (Setting state during render is React's
  // pattern for initialising from data that arrives later.)
  const [formOpen, setIsFormOpen] = useState<boolean | null>(null);
  if (formOpen === null && tools !== undefined) {
    setIsFormOpen(tools.length === 0);
  }
  const isFormOpen = formOpen ?? false; // closed while the list loads
  const toggleRef = useRef<HTMLButtonElement>(null);
  const formAreaRef = useRef<HTMLDivElement>(null);

  function setFormOpen(open: boolean) {
    if (creating) return;
    setIsFormOpen(open);
    if (open) {
      // Wait a frame so `inert` is gone, then move to the first field.
      requestAnimationFrame(() =>
        formAreaRef.current
          ?.querySelector("input")
          ?.focus({ preventScroll: true }),
      );
    }
  }

  function closeEdit(toolId: Id<"tools">) {
    setEditing(null);
    focusWhenReady(`edit-${toolId}`); // back to the card's Edit button
  }

  return (
    <>
      <title>My listings · LendLoop</title>
      <PageTitle
        title="My listings"
        subtitle="Tools you're willing to lend."
        action={me?.isTrustedLender ? <TrustedBadge /> : undefined}
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        {/* First in the page, so on a phone "List a tool" isn't below every
            listing; on wide screens it sits in the right-hand column. */}
        <aside className="h-fit card lg:col-start-2 lg:row-start-1">
          <h2 id="new-tool-title" className="font-semibold">
            <button
              ref={toggleRef}
              type="button"
              aria-expanded={isFormOpen}
              aria-controls="new-tool-form"
              disabled={creating}
              className="flex w-full items-center justify-between rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => setFormOpen(!isFormOpen)}
            >
              List a tool
              <span
                aria-hidden="true"
                className={`text-lg leading-none transition-transform duration-300 motion-reduce:transition-none ${
                  isFormOpen ? "rotate-45" : ""
                }`}
              >
                +
              </span>
            </button>
          </h2>
          <div
            id="new-tool-form"
            ref={formAreaRef}
            inert={!isFormOpen}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !creating) {
                setFormOpen(false);
                toggleRef.current?.focus();
              }
            }}
            className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${
              isFormOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
            }`}
          >
            {/* Padding lives inside the clipped area so it animates too. */}
            <div className="min-h-0 overflow-hidden">
              <div className="pt-4">
                <ToolForm
                  labelledBy="new-tool-title"
                  submitLabel="List tool"
                  onSubmit={create}
                  onPendingChange={setCreating}
                  successMessage={(v) => `${v.name.trim()} is listed.`}
                />
              </div>
            </div>
          </div>
        </aside>
        <section
          aria-labelledby="your-tools"
          className="lg:col-start-1 lg:row-start-1"
        >
          <h2 id="your-tools" className="sr-only">
            Your tools
          </h2>
          {tools === undefined ? (
            <Loading />
          ) : tools.length === 0 ? (
            <EmptyState>
              You haven&apos;t listed anything yet. Use{" "}
              <strong>List a tool</strong> to add your first one.
            </EmptyState>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2">
              {tools.map((tool) =>
                editing === tool._id ? (
                  <li key={tool._id} className="sm:col-span-2">
                    <EditTool
                      tool={tool}
                      onDone={() => closeEdit(tool._id)}
                      onPendingChange={setSavingEdit}
                    />
                  </li>
                ) : (
                  <ToolCard key={tool._id} tool={tool}>
                    <div className="flex flex-wrap gap-2">
                      <button
                        id={`edit-${tool._id}`}
                        type="button"
                        disabled={savingEdit}
                        // aria-disabled, not disabled, while locked by a
                        // loan: it stays focusable, so the reason is read.
                        aria-disabled={hasApprovedLoan(tool) || undefined}
                        aria-describedby={
                          hasApprovedLoan(tool)
                            ? `edit-locked-${tool._id}`
                            : undefined
                        }
                        className="btn-secondary"
                        onClick={() =>
                          !hasApprovedLoan(tool) && setEditing(tool._id)
                        }
                      >
                        Edit
                      </button>
                      <RemoveToolButton tool={tool} />
                    </div>
                    {hasApprovedLoan(tool) && (
                      <p
                        id={`edit-locked-${tool._id}`}
                        className="mt-2 text-xs text-ink-muted"
                      >
                        You can edit it once its approved loan is returned or
                        cancelled.
                      </p>
                    )}
                  </ToolCard>
                ),
              )}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
