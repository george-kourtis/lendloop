import type { Metadata } from "next";
import { ErrorState } from "@/components/ui/ErrorState";

export const metadata: Metadata = {
  title: "Page not found · LendLoop",
};

/** Shown for unknown URLs and for any notFound() call without its own page. */
export default function NotFound() {
  return (
    <ErrorState
      title="Page not found"
      message="This page doesn't exist or has moved."
    />
  );
}
