/** Test users in the Clerk development instance (see README "End-to-end tests"). */
export type TestUser = "admin" | "borrower";

export const TEST_USERS: readonly TestUser[] = ["admin", "borrower"];

const EMAIL_VARS: Record<TestUser, string> = {
  admin: "E2E_ADMIN_EMAIL",
  borrower: "E2E_BORROWER_EMAIL",
};

export function emailOf(user: TestUser): string {
  const name = EMAIL_VARS[user];
  const email = process.env[name];
  if (!email) {
    throw new Error(`Set ${name} in .env.local (see .env.local.example).`);
  }
  return email;
}

/**
 * Where auth.setup.ts saves a user's signed-in browser state. Pass it as
 * `storageState` (test.use or browser.newContext) to start signed in.
 */
export function sessionFile(user: TestUser): string {
  return `playwright/.auth/${user}.json`;
}
