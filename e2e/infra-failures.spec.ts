import { emailOf } from "./auth";
import { startService, stopService } from "./commands";
import { expect, test } from "./fixtures";
import { card, listTool, removeTool, requestTool } from "./loans";
import { findEmails, waitForEmail } from "./mailpit";

/*
 * What people see when the automation is down. These stop n8n or Mailpit, so
 * they run only in the opt-in infra project (`npm run test:e2e:infra`), on
 * their own, one at a time.
 */

test.describe.configure({ mode: "serial" });
// Waits on retries: Convex's (10 seconds, then a minute) and n8n's email node.
test.setTimeout(300_000);

test("with n8n down the failure shows on the loan, and the retry sends it @infra @writes", async ({
  lender,
  borrower,
}) => {
  const toolName = `E2E ladder ${Date.now()}`;
  const request = card(lender, toolName);
  try {
    await listTool(lender, toolName);
    await stopService("n8n");
    await requestTool(borrower, toolName);

    await lender.goto("/incoming");
    await expect(
      request.getByText(
        // Members get a plain reason; the code (n8n_unreachable) is admin-only.
        /Request email failed .*\(it couldn't be sent\)/,
      ),
    ).toBeVisible();

    // Health can answer before n8n registers its webhooks. If the 10-second
    // retry gets a startup 404, Convex waits another minute before trying
    // again. Allow that retry and processing time (convex/automation.ts).
    await startService("n8n");
    await expect(request.getByText(/Request email sent/)).toBeVisible({
      timeout: 120_000,
    });
    await waitForEmail(
      emailOf("admin"),
      `[LendLoop] New borrow request for your ${toolName}`,
    );
    expect(
      await findEmails(
        emailOf("admin"),
        `[LendLoop] New borrow request for your ${toolName}`,
      ),
    ).toHaveLength(1);
  } finally {
    await startService("n8n");
    await removeTool(lender, toolName);
  }
});

test("with email down n8n reports the failure back @infra @writes", async ({
  lender,
  borrower,
}) => {
  const toolName = `E2E wheelbarrow ${Date.now()}`;
  const request = card(lender, toolName);
  try {
    await listTool(lender, toolName);
    await stopService("mailpit");
    await requestTool(borrower, toolName);

    await lender.goto("/incoming");
    // n8n tries the email 3 times, 5 seconds apart, each try waiting on DNS
    // for the stopped host: usually about 30 seconds, slower just after the
    // n8n restart in the test above.
    await expect(
      request.getByText(
        /Request email failed .*\(the email couldn't be delivered\)/,
      ),
    ).toBeVisible({ timeout: 270_000 });
  } finally {
    await startService("mailpit");
    await removeTool(lender, toolName);
  }
});
