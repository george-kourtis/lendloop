import { clerk, clerkSetup } from "@clerk/testing/playwright";
import { expect, test as setup } from "@playwright/test";
import { emailOf, sessionFile, TEST_USERS } from "./auth";
import { PAGE_SIZE } from "../convex/lib/constants";
import { convexData, convexRun } from "./commands";

// Runs before the desktop and phone projects (their `dependencies`). One file,
// in order: the testing token before the sign-ins, the sign-ins before the
// seed.
setup.describe.configure({ mode: "serial" });

setup("get a Clerk testing token", async () => {
  // Needs CLERK_SECRET_KEY from a development instance. Lets the sign-ins
  // below skip Clerk's bot protection.
  await clerkSetup();
});

for (const user of TEST_USERS) {
  setup(`sign in as ${user}`, async ({ page }) => {
    // Clerk's helper needs a page that loads Clerk: the public landing page.
    // It finds the user by email and signs in with a one-time ticket, so no
    // password is stored anywhere.
    await page.goto("/");
    await clerk.signIn({ page, emailAddress: emailOf(user) });

    // A signed-in page renders only once the Convex profile exists, so the
    // saved session is ready to use.
    await page.goto("/tools");
    await expect(
      page.getByRole("heading", { level: 1, name: "All tools" }),
    ).toBeVisible();

    await page.context().storageState({ path: sessionFile(user) });
  });
}

// Seeded data for tests that act on existing state (requests waiting on the
// admin, overlapping requests, neighbours' listings) without creating it
// through the forms. `demo:seed` needs the admin's profile, so it runs after
// the sign-ins. It adds its loans again on every call, so it runs once per
// fresh database (`npm run test:e2e` empties it first).
setup("seed demo data for the admin", async () => {
  const users = await convexData("users", 500);
  const seeded = users.some((u) =>
    String(u.tokenIdentifier).endsWith("|demo-dan"),
  );
  if (seeded) return;
  // More tools than a page holds, so "Load more" has something to load.
  // First, so demo:seed's own tools are the newest (top of the lists).
  const pageSize = Math.max(PAGE_SIZE.tools, PAGE_SIZE.publicTools);
  await convexRun("demo:seedFillerTools", { count: pageSize + 5 });
  await convexRun("demo:seed", { email: emailOf("admin") });
});
