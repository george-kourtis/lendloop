"use client";

import { SignInButton, useAuth } from "@clerk/nextjs";
import { Loading } from "@/components/ui/Loading";
import { Problem } from "@/components/layout/Problem";

/** Sign-in prompt, or a setup hint when Convex rejected a Clerk session. */
export function NotSignedIn() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <Loading />;

  // Clerk says signed in, but Convex rejected the session token. This is
  // almost always a setup problem, so say so instead of asking to sign in.
  if (isSignedIn) {
    return (
      <Problem title="We couldn't verify your session">
        You&apos;re signed in, but the LendLoop server didn&apos;t accept your
        session. Try signing out and back in. If you&apos;re running LendLoop
        locally, check the Clerk setup in the README (Convex integration and
        session token claims).
      </Problem>
    );
  }

  return (
    <div className="card text-center">
      <p className="mb-4">Please sign in to continue.</p>
      <SignInButton mode="modal">
        <button type="button" className="btn-primary">
          Sign in to lend or borrow
        </button>
      </SignInButton>
    </div>
  );
}
