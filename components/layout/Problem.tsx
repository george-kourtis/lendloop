import type { ReactNode } from "react";

/** An error card for SignedInPage: a title and what to try. */
export function Problem({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div role="alert" className="card border-danger-line">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="mt-2 text-sand-700">{children}</p>
    </div>
  );
}
