"use client";

import { useEffect, useId, useRef, useState } from "react";

export type Option = { value: string; label: string };

/**
 * Search box plus sort and filter selects for an admin list. The search
 * input updates the URL after a short pause, not on every keystroke.
 */
export function AdminToolbar({
  search,
  onSearch,
  searchLabel,
  searchHint,
  selects,
}: {
  search: string;
  onSearch: (value: string) => void;
  searchLabel: string;
  /** e.g. "Name, email or member ID". */
  searchHint: string;
  selects: {
    label: string;
    value: string;
    options: Option[];
    onChange: (value: string) => void;
    /** Shown instead of the select's value when it can't apply. */
    disabledReason?: string;
  }[];
}) {
  const id = useId();
  const [text, setText] = useState(search);
  const [shown, setShown] = useState(search);
  const latest = useRef(onSearch);

  // Follow the URL when it changes from outside (back button, a link), but
  // not when it's just catching up with what was typed.
  if (search !== shown) {
    setShown(search);
    if (search !== text.trim()) setText(search);
  }

  useEffect(() => {
    latest.current = onSearch;
  });
  useEffect(() => {
    if (text.trim() === search) return;
    const timer = setTimeout(() => latest.current(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text, search]);

  return (
    <search className="mb-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <div>
        <label htmlFor={`${id}-q`} className="field-label">
          {searchLabel}
        </label>
        <input
          id={`${id}-q`}
          type="search"
          className="field-control"
          placeholder={searchHint}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") latest.current(text.trim());
          }}
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <div className="flex flex-wrap gap-3">
        {selects.map((s, i) => (
          <div key={s.label}>
            <label htmlFor={`${id}-s${i}`} className="field-label">
              {s.label}
            </label>
            <select
              id={`${id}-s${i}`}
              className="field-control"
              value={s.value}
              onChange={(e) => s.onChange(e.target.value)}
              disabled={s.disabledReason !== undefined}
              title={s.disabledReason}
            >
              {s.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
    </search>
  );
}
