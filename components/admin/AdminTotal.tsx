/**
 * Big total at the top of an admin page, with an optional breakdown. On
 * phones it wraps under the subtitle, so it reads as one left-aligned line
 * ("8 members · 2 Trusted Lenders"); from sm up it stacks on the right.
 */
export function AdminTotal({
  value,
  label,
  detail,
}: {
  value: number | undefined;
  label: string;
  detail?: string;
}) {
  return (
    <div className="flex items-baseline gap-2 sm:block sm:text-right">
      <p className="font-display text-2xl font-semibold tabular-nums sm:text-3xl">
        {value === undefined ? "–" : value.toLocaleString("en-GB")}
      </p>
      <p className="text-sm text-ink-muted">
        {label}
        {detail && (
          <>
            <span className="sm:hidden">{" · "}</span>
            <span className="sm:block sm:text-xs">{detail}</span>
          </>
        )}
      </p>
    </div>
  );
}
