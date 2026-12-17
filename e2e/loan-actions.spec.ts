import { expect, test } from "./fixtures";
import { card } from "./loans";
import { waitForEmail } from "./mailpit";

/*
 * Decline and cancel on seeded data (demo:seed in auth.setup.ts), from the
 * admin test user's side. Each test owns its rows:
 *   - Carol's request for the admin's Pressure washer (pending)
 *   - the admin's own requests: Dan's Lawn mower (pending) and Carol's
 *     Circular saw (approved, starts in 5 days)
 * Seeded neighbours' emails are <name>@example.com, so their notifications
 * land in the e2e Mailpit too.
 *
 * @writes: changes seeded rows, so desktop only.
 */

test("declining moves the request to History, keeps focus and emails the borrower @writes", async ({
  lender,
}) => {
  await lender.goto("/incoming");
  const request = card(lender, "Pressure washer").filter({
    hasText: "Borrower: Carol",
  });
  await request.getByRole("button", { name: "Decline" }).click();
  // Declining is final and emails the borrower, so it asks first.
  await request.getByRole("button", { name: "Yes, decline" }).click();

  await test.step("it is confirmed and announced", async () => {
    await expect(
      lender
        .getByRole("status")
        .filter({ hasText: "Declined: Pressure washer for Carol." }),
    ).toBeVisible();
  });

  await test.step("focus moves to the page heading, not lost", async () => {
    // The Decline button went with the card's move to History.
    await expect(
      lender.getByRole("heading", { level: 1, name: "Incoming requests" }),
    ).toBeFocused();
  });

  await test.step("the card is in History, with no actions", async () => {
    await lender
      .getByRole("navigation", { name: "Filter loans" })
      .getByRole("link", { name: /^History/ })
      .click();
    await expect(lender).toHaveURL(/section=history/);
    await expect(request.getByText("Declined", { exact: true })).toBeVisible();
    await expect(request.getByRole("button")).toHaveCount(0);
  });

  await test.step("Carol is emailed", async () => {
    await waitForEmail(
      "carol@example.com",
      "[LendLoop] Request declined: Pressure washer",
    );
  });
});

test("a borrower cancels a pending request, and an approved loan before it starts @writes", async ({
  lender: me,
}) => {
  await me.goto("/requests");

  await test.step("a pending request cancels at once", async () => {
    const mower = card(me, "Lawn mower");
    await mower.getByRole("button", { name: "Cancel request" }).click();
    await expect(
      me
        .getByRole("status")
        .filter({ hasText: "Request for Lawn mower cancelled." }),
    ).toBeVisible();
    await expect(mower.getByText("Cancelled", { exact: true })).toBeVisible();
  });

  await test.step("an approved loan asks first, since the lender is told", async () => {
    const saw = card(me, "Circular saw");
    await saw.getByRole("button", { name: "Cancel loan" }).click();
    const confirm = saw.getByRole("group", {
      name: "Cancel your loan of Circular saw? The lender will be told.",
    });
    await confirm.getByRole("button", { name: "Yes, cancel" }).click();
    await expect(
      me
        .getByRole("status")
        .filter({ hasText: "Loan for Circular saw cancelled." }),
    ).toBeVisible();
    await expect(saw.getByText("Cancelled", { exact: true })).toBeVisible();
  });

  await test.step("the saw's lender, Carol, is emailed", async () => {
    await waitForEmail(
      "carol@example.com",
      "[LendLoop] Cancelled: Circular saw",
    );
  });
});
