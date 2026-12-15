export function PendingBadge({ count }: { count: number }) {
  if (count === 0) return null;

  return (
    <>
      {/* aria-label isn't read on a plain span: hide the bare number and
          give screen readers a full phrase instead. */}
      <span
        aria-hidden="true"
        className="ml-1.5 rounded-full bg-warning-soft px-1.5 text-xs font-medium text-warning"
      >
        {count}
      </span>
      <span className="sr-only">, {count} waiting for your decision</span>
    </>
  );
}
