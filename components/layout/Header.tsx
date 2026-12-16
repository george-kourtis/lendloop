"use client";

import Link from "next/link";
import { Authenticated, Unauthenticated } from "convex/react";
import { SignInButton, UserButton } from "@clerk/nextjs";
import { LogoMark } from "@/components/icons/LogoMark";
import { AdminLink } from "@/components/layout/AdminLink";
import { DesktopNav } from "@/components/layout/DesktopNav";
import { MobileTabBar } from "@/components/layout/MobileTabBar";

/**
 * From lg up the links sit in the header. On smaller screens they move to a
 * tab bar fixed to the bottom of the screen (thumb reach, always visible),
 * and only the logo, the Admin pill and the avatar stay at the top.
 */
export function Header() {
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-5xl items-center gap-x-6 px-4 py-3">
        <Link
          href="/"
          className="flex items-center gap-2 text-lg font-semibold tracking-tight text-moss-800"
        >
          <LogoMark />
          LendLoop
        </Link>
        <Authenticated>
          <DesktopNav />
          <div className="ml-auto flex items-center gap-3">
            <AdminLink className="lg:hidden" />
            <UserButton />
          </div>
          <MobileTabBar />
        </Authenticated>
        <Unauthenticated>
          <div className="ml-auto">
            <SignInButton mode="modal">
              <button type="button" className="btn-primary">
                Sign in
              </button>
            </SignInButton>
          </div>
        </Unauthenticated>
      </div>
    </header>
  );
}
