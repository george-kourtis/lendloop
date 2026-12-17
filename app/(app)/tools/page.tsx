"use client";

import { useEffect, useRef, useState } from "react";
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
  // What's typed; the URL follows it after a short pause.
  const [text, setText] = useState(params.q);
  const [shown, setShown] = useState(params.q);
  const latestSetParams = useRef(setParams);
  const search = params.q;
  // Changing either starts again from the first page.
  const {
    results: tools,
    status,
    loadMore,
  } = usePaginatedQuery(
    api.tools.list,
    {
      category: oneOf(params.category, TOOL_CATEGORIES),
      search: search || undefined,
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

  // Follow the URL when it changes from outside (a link), but not when it's
  // just catching up with what was typed.
  if (search !== shown) {
    setShown(search);
    if (search !== text.trim()) setText(search);
  }

  function closeRequest(toolId: Id<"tools">, sent: boolean) {
    setRequesting(null);
    // Keep keyboard focus on this card: on the "Request pending" note after
    // sending, or back on the button after cancelling.
    focusWhenReady(sent ? `pending-${toolId}` : `request-${toolId}`);
  }

  useEffect(() => {
    latestSetParams.current = setParams;
  });
  useEffect(() => {
    if (text.trim() === search) return;
    const timer = setTimeout(
      () => latestSetParams.current({ q: text.trim() }),
      300,
    );
    return () => clearTimeout(timer);
  }, [text, search]);

  return (
    <>
      <title>All tools · LendLoop</title>
      <PageTitle
        title="All tools"
        subtitle="Everything your neighbours are happy to lend."
      />
      <search className="mb-6 grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem] sm:items-end">
        {/* One query after typing pauses, not one per keystroke. */}
        <div>
          <label htmlFor="tool-search" className="field-label">
            Name
          </label>
          <input
            id="tool-search"
            type="search"
            className="field-control"
            placeholder="e.g. drill"
            maxLength={LIMITS.search}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") setParams({ q: text.trim() });
            }}
            autoComplete="off"
          />
        </div>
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
          {search
            ? `No tools match "${search}"${category ? " in this category" : ""}.`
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
            key={`${category}|${search}`}
            status={status}
            onLoadMore={() => loadMore(PAGE_SIZE.tools)}
            label="Load more tools"
          />
        </section>
      )}
    </>
  );
}
