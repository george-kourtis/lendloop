/**
 * The calendar date ("YYYY-MM-DD") on this device at `ms`, in its own
 * timezone: what the member calls "today". The server accepts it for loan
 * actions when it is within a day of UTC (convex/lib/today.ts).
 */
export function localDate(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
