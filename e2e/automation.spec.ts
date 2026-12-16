import { emailOf } from "./auth";
import { convexRun, runDailyReminders, runWorkflow } from "./commands";
import { expect, test } from "./fixtures";
import {
  approveRequest,
  card,
  listTool,
  removeTool,
  requestTool,
} from "./loans";
import {
  emailText,
  findEmails,
  findEmailsBySubject,
  linkPath,
  waitForEmail,
} from "./mailpit";
import { seededLoanId } from "./seeded";

/*
 * The automation loop on the running stack: Convex queues a signed webhook,
 * n8n emails through Mailpit and reports back, and the loan card shows the
 * result. Needs `docker compose up` (Convex, n8n, Mailpit).
 *
 * @writes: real rows and emails, so desktop only. Serial: the reminder run
 * handles every due loan in the database, so these tests shouldn't overlap.
 */
test.describe.configure({ mode: "serial" });

/** Set by the expiry test, checked by the admin digest test after it. */
let expiredToolName: string | undefined;
test.slow(); // n8n runs and email round trips take seconds each

test("request and approval emails reach the right person and show on the loan @writes", async ({
  lender,
  borrower,
}) => {
  const toolName = `E2E ladder ${Date.now()}`;
  try {
    await listTool(lender, toolName);
    await requestTool(borrower, toolName);

    const loanId = await test.step("the lender is emailed", async () => {
      const text = await waitForEmail(
        emailOf("admin"),
        `[LendLoop] New borrow request for your ${toolName}`,
      );
      return linkPath(text, "/incoming");
    });

    await test.step("the email's link opens the request", async () => {
      await lender.goto(loanId.path);
      const loan = card(lender, toolName);
      await expect(loan).toBeInViewport();
      // n8n reported the email back to Convex.
      await expect(loan.getByText(/Request email sent/)).toBeVisible();
    });

    await approveRequest(lender, toolName);

    await test.step("the borrower is emailed about the approval", async () => {
      const text = await waitForEmail(
        emailOf("borrower"),
        `[LendLoop] Approved: ${toolName}`,
      );
      expect(linkPath(text, "/requests").loanId).toBe(loanId.loanId);
      await borrower.goto("/requests");
      await expect(
        card(borrower, toolName).getByText(/Approval email sent/),
      ).toBeVisible();
    });
  } finally {
    await removeTool(lender, toolName);
  }
});

test("an overdue loan gets one reminder a day @writes", async ({
  lender,
  borrower,
}) => {
  const toolName = `E2E saw ${Date.now()}`;
  const subject = `[LendLoop] Reminder: please return ${toolName}`;
  try {
    await listTool(lender, toolName);
    await requestTool(borrower, toolName);
    const { loanId } = linkPath(
      await waitForEmail(
        emailOf("admin"),
        `[LendLoop] New borrow request for your ${toolName}`,
      ),
      "/incoming",
    );
    await approveRequest(lender, toolName);

    await test.step("the loan becomes a day overdue", async () => {
      // One day: the lender's own notice only starts at three.
      await convexRun("demo:makeOverdue", { loanId, daysOverdue: 1 });
    });

    await test.step("the reminder run emails the borrower", async () => {
      await runDailyReminders();
      await waitForEmail(emailOf("borrower"), subject);
      await borrower.goto("/requests");
      await expect(
        card(borrower, toolName).getByText(/Overdue reminder sent/),
      ).toBeVisible();
    });

    await test.step("a second run the same day sends nothing", async () => {
      await runDailyReminders();
      expect(await findEmails(emailOf("borrower"), subject)).toHaveLength(1);
    });
  } finally {
    await removeTool(lender, toolName);
  }
});

test("an unanswered request expires and both people are told @writes", async ({
  lender,
  borrower,
}) => {
  const toolName = `E2E tent ${Date.now()}`;
  const subject = `[LendLoop] Request expired: ${toolName}`;
  expiredToolName = toolName;
  try {
    await listTool(lender, toolName);
    await requestTool(borrower, toolName);
    const { loanId } = linkPath(
      await waitForEmail(
        emailOf("admin"),
        `[LendLoop] New borrow request for your ${toolName}`,
      ),
      "/incoming",
    );

    await test.step("its start date passes with no answer", async () => {
      await convexRun("demo:setLoanDates", {
        loanId,
        startInDays: -1,
        endInDays: -1,
      });
    });

    await test.step("until the cron closes it, it can only be declined", async () => {
      await lender.goto("/incoming");
      const request = card(lender, toolName);
      await expect(
        request.getByRole("button", { name: "Decline" }),
      ).toBeVisible();
      await expect(
        request.getByRole("button", { name: "Approve" }),
      ).toHaveCount(0);
    });

    await test.step("the daily expiry job closes it", async () => {
      // The daily 12:07 UTC cron, run now.
      await convexRun("loans:expire");
    });

    await test.step("both people are emailed", async () => {
      await waitForEmail(emailOf("borrower"), subject);
      await waitForEmail(emailOf("admin"), subject);
      await lender.goto("/incoming");
      // Only the lender's own expiry email: the borrower's isn't listed.
      await expect(
        card(lender, toolName).getByText(/Expiry email sent/),
      ).toHaveCount(1);
      await borrower.goto("/requests");
      await expect(
        card(borrower, toolName).getByText(/Expiry email sent/),
      ).toHaveCount(1);
    });
  } finally {
    await removeTool(lender, toolName);
  }
});

// Seeded: Eve's loan of the admin's Four-person tent (approved, 2 days
// overdue). No other test changes it; the reminder runs above already sent
// Eve her overdue reminder for today.
test("a loan 3 days overdue also alerts the lender, once @writes", async () => {
  const subject = "[LendLoop] Four-person tent is 3 days overdue";
  const loanId = await seededLoanId("Four-person tent", "Eve");
  await convexRun("demo:makeOverdue", { loanId, daysOverdue: 3 });

  await runDailyReminders();
  await waitForEmail(emailOf("admin"), subject);

  await runDailyReminders();
  expect(await findEmails(emailOf("admin"), subject)).toHaveLength(1);
});

// Seeded: Dan's loan of the Pressure washer (approved, started) and Carol's
// loan of the Four-person tent (approved, starts in a week). No other test
// changes them.
test("due-soon and pickup reminders go to the right people @writes", async () => {
  await convexRun("demo:setLoanDates", {
    loanId: await seededLoanId("Pressure washer", "Dan"),
    startInDays: -1,
    endInDays: 1,
  });
  await convexRun("demo:setLoanDates", {
    loanId: await seededLoanId("Four-person tent", "Carol"),
    startInDays: 1,
    endInDays: 3,
  });

  await runDailyReminders();

  await test.step("the borrower due back tomorrow", () =>
    waitForEmail(
      "dan@example.com",
      "[LendLoop] Pressure washer is due back tomorrow",
    ));
  await test.step("the borrower picking up tomorrow", () =>
    waitForEmail(
      "carol@example.com",
      "[LendLoop] Pickup tomorrow: Four-person tent",
    ));
  await test.step("the lender handing over tomorrow", () =>
    waitForEmail(
      emailOf("admin"),
      "[LendLoop] Your Four-person tent goes out tomorrow",
    ));
});

test("the admin digest lists overdue loans and expired requests @writes", async () => {
  if (!expiredToolName) throw new Error("Runs after the expiry test.");
  await runWorkflow("adminDigest");

  const prefix = "[LendLoop ops] Daily digest";
  let id: string | undefined;
  await expect
    .poll(async () => (id = (await findEmailsBySubject(prefix))[0]?.ID), {
      message: "the digest email",
    })
    .toBeDefined();
  const text = await emailText(String(id));

  expect(text).toContain("Loans 3+ days overdue");
  expect(text).toMatch(/Four-person tent: due back \S+, 3 days overdue/);
  expect(text).toContain("Requests that expired without an answer");
  expect(text).toContain(expiredToolName);
  // Data minimisation: tool names, dates and loan ids, never people.
  for (const name of ["Carol", "Dan", "Eve", emailOf("admin")]) {
    expect(text).not.toContain(name);
  }
});
