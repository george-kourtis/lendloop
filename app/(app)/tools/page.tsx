"use client";

import { useState } from "react";
import Link from "next/link";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useToday } from "@/hooks/useToday";
import { useListParams } from "@/hooks/useListParams";
import type { Id } from "@/convex/_generated/dataModel";
import { LIMITS, PAGE_SIZE, TOOL_CATEGORIES } from "@/convex/lib/constants";
import { CATEGORY_LABELS } from "@/lib/format";
import { focusWhenReady } from "@/lib/focus";
import { oneOf } from "@/lib/oneOf";
import { EmptyState } from "@/components/ui/EmptyState";
import { Loading } from "@/components/ui/Loading";
import { LoadMore } from "@/components/ui/LoadMore";
import { PageTitle } from "@/components/ui/PageTitle";
import { RequestForm } from "./_components/RequestForm";
import { ToolCard } from "@/components/tools/ToolCard";

export default function ToolsPage() {
  // Search and category live in the URL, so a refresh or a shared link
  // keeps them.
  const [params, setParams] = useListParams({ category: "", q: "" });
  const today = useToday();
  // Changing either starts again from the first page.
  const {
    results: tools,
    status,
    loadMore,
  } = usePaginatedQuery(
    api.tools.list,
    {
      category: oneOf(params.category, TOOL_CATEGORIES),
      search: params.q || undefined,
      today,
    },
    {
      initialNumItems: PAGE_SIZE.tools,
    },
  );
  const [requesting, setRequesting] = useState<Id<"tools"> | null>(null);
  // While a request is sending, no other form may open: the one sending
  // closes itself when it finishes, and would take a newer form with it.
  const [sending, setSending] = useState(false);
  const category = oneOf(params.category, TOOL_CATEGORIES) ?? "";

  function closeRequest(toolId: Id<"tools">, sent: boolean) {
    setRequesting(null);
    // Keep keyboard focus on this card: on the "Request pending" note after
    // sending, or back on the button after cancelling.
    focusWhenReady(sent ? `pending-${toolId}` : `request-${toolId}`);
  }

  return (
    <>
      <title>All tools · LendLoop</title>
      <PageTitle
        title="All tools"
        subtitle="Everything your neighbours are happy to lend."
      />
      <search className="mb-6 grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem] sm:items-end">
        {/* Searches on Enter (or the button): one query per search, not per
            keystroke. Re-keyed by the URL so back/forward refills it. */}
        <form
          key={params.q}
          onSubmit={(e) => {
            e.preventDefault();
            const q = new FormData(e.currentTarget).get("q");
            setParams({ q: typeof q === "string" ? q.trim() : "" });
          }}
        >
          <label htmlFor="tool-search" className="field-label">
            Name
          </label>
          <div className="flex gap-2">
            <input
              id="tool-search"
              name="q"
              type="search"
              className="field-control"
              placeholder="e.g. drill"
              maxLength={LIMITS.search}
              defaultValue={params.q}
            />
            <button type="submit" className="btn-secondary">
              Search
            </button>
          </div>
        </form>
        <div>
          <label htmlFor="category-filter" className="field-label">
            Category
          </label>
          <select
            id="category-filter"
            className="field-control"
            value={category}
            onChange={(e) => setParams({ category: e.target.value })}
          >
            <option value="">All categories</option>
            {TOOL_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </div>
      </search>

      {status === "LoadingFirstPage" ? (
        <Loading />
      ) : tools.length === 0 ? (
        <EmptyState>
          {params.q
            ? `No tools match "${params.q}"${category ? " in this category" : ""}.`
            : category
              ? "No tools in this category yet."
              : "No tools listed yet."}{" "}
          <Link
            href="/listings"
            className="font-medium text-moss-800 underline"
          >
            List one of yours
          </Link>
        </EmptyState>
      ) : (
        <section aria-labelledby="tools-heading">
          <h2 id="tools-heading" className="sr-only">
            Tools
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tools.map((tool) => (
              <ToolCard key={tool._id} tool={tool}>
                {requesting === tool._id ? (
                  <RequestForm
                    toolId={tool._id}
                    toolName={tool.name}
                    onDone={(sent) => closeRequest(tool._id, sent)}
                    onPendingChange={setSending}
                  />
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {!tool.isMine &&
                      (tool.hasPendingRequest ? (
                        <p
                          id={`pending-${tool._id}`}
                          tabIndex={-1}
                          role="status"
                          className="text-sm text-ink-muted"
                        >
                          Request pending.{" "}
                          <Link
                            href="/requests"
                            className="font-medium text-moss-800 underline"
                          >
                            View in My requests
                          </Link>
                        </p>
                      ) : (
                        <button
                          id={`request-${tool._id}`}
                          type="button"
                          className="btn-primary"
                          disabled={sending}
                          onClick={() => setRequesting(tool._id)}
                        >
                          Request to borrow
                        </button>
                      ))}
                  </div>
                )}
              </ToolCard>
            ))}
          </ul>
          <LoadMore
            key={`${category}|${params.q}`}
            status={status}
            onLoadMore={() => loadMore(PAGE_SIZE.tools)}
            label="Load more tools"
          />
        </section>
      )}
    </>
  );
}
