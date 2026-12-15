import { auth } from "@clerk/nextjs/server";
import { SignedInPage } from "@/components/layout/SignedInPage";
import { AnnouncerProvider } from "@/contexts/AnnouncerProvider";

/**
 * Shared layout for every signed-in page (the "(app)" route group doesn't
 * change URLs). Pages only mount once the user is signed in and their Convex
 * profile exists, so the queries inside each page never run too early.
 *
 * auth.protect() sends signed-out visitors to sign-in before anything
 * renders. It covers every route in this group, so a new page can't be left
 * out of a path list. Access to data is still enforced by every Convex
 * function. A loading.tsx or Suspense boundary above this layout would turn
 * the sign-in redirect into an in-stream redirect (200 + client redirect)
 * instead of a 307, so keep auth.protect() above any Suspense.
 */
export default async function SignedInLayout({ children }: LayoutProps<"/">) {
  await auth.protect();

  return (
    <AnnouncerProvider>
      <SignedInPage>{children}</SignedInPage>
    </AnnouncerProvider>
  );
}
