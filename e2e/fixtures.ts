import { test as base, type Browser, type Page } from "@playwright/test";
import { sessionFile, type TestUser } from "./auth";

/**
 * `test` with two signed-in pages in separate browsers: `lender` (the admin
 * test user, who lists tools) and `borrower`. Each starts with a session
 * saved by auth.setup.ts.
 */
export const test = base.extend<{ lender: Page; borrower: Page }>({
  lender: async ({ browser }, use) => {
    await providePageAs(browser, "admin", use);
  },
  borrower: async ({ browser }, use) => {
    await providePageAs(browser, "borrower", use);
  },
});

export { expect } from "@playwright/test";

async function providePageAs(
  browser: Browser,
  user: TestUser,
  provide: (page: Page) => Promise<void>,
) {
  const context = await browser.newContext({ storageState: sessionFile(user) });
  await provide(await context.newPage());
  await context.close();
}
