import { clerkMiddleware } from "@clerk/nextjs/server";

// Makes Clerk's session available to server code (auth()). Access checks
// live next to what they protect: the (app) layout calls auth.protect(),
// and every Convex function checks the caller again.
export default clerkMiddleware();

export const config = {
  matcher: [
    // Skip Next.js internals and static files.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
