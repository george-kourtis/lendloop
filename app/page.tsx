"use client";

import Link from "next/link";
import { Authenticated, Unauthenticated } from "convex/react";
import { SignInButton } from "@clerk/nextjs";
import { LogoMark } from "@/components/icons/LogoMark";
import { PublicToolList } from "./_components/PublicToolList";

export default function HomePage() {
  return (
    <div className="space-y-10">
      <section className="py-6 text-center">
        <LogoMark className="mx-auto mb-4 block size-16" />
        <h1 className="text-4xl font-semibold tracking-tight text-moss-800">
          LendLoop
        </h1>
        <p className="mt-2 text-lg text-ink-muted">
          Borrow what you need. Lend what you don&apos;t.
        </p>
        <div className="mt-6">
          <Unauthenticated>
            <SignInButton mode="modal">
              <button
                type="button"
                className="btn-primary px-5 py-2.5 text-base"
              >
                Sign in to lend or borrow
              </button>
            </SignInButton>
          </Unauthenticated>
          <Authenticated>
            <Link href="/tools" className="btn-primary px-5 py-2.5 text-base">
              Browse tools
            </Link>
          </Authenticated>
        </div>
      </section>
      <PublicToolList />
    </div>
  );
}
