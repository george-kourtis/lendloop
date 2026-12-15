/** Announced to screen readers when it appears. */
export function ErrorText({ message }: { message: string | null }) {
  return (
    <p role="alert" className="text-sm text-danger empty:hidden">
      {message}
    </p>
  );
}
