/** "12 results" while searching (counted from what has loaded). */
export function ResultCount({ count, more }: { count: number; more: boolean }) {
  return (
    <p className="mb-3 text-sm text-ink-muted" role="status">
      {count}
      {more ? "+" : ""} {count === 1 && !more ? "result" : "results"}
    </p>
  );
}
