import { expect, test } from "./fixtures";
import { card, requestTool } from "./loans";

// Uses seeded data (demo:seed in auth.setup.ts): Eve's Kayak, which has no
// loans. No other test touches it.
//
// @writes: removes a listing, so desktop only.
test("an admin removes a listing and the open request on it is cancelled @writes", async ({
  lender: admin,
  borrower,
}) => {
  await test.step("the borrower asks for Eve's kayak", () =>
    requestTool(borrower, "Kayak"));

  await test.step("the admin removes the listing", async () => {
    await admin.goto("/admin/listings?q=Kayak");
    const listing = card(admin, "Kayak");
    await listing.getByRole("button", { name: "Remove" }).click();
    await listing.getByRole("button", { name: "Yes, remove" }).click();
    await expect(
      listing.getByRole("button", { name: "Remove", exact: true }),
    ).toHaveCount(0);
  });

  await test.step("the request is cancelled and says why", async () => {
    await borrower.goto("/requests");
    const request = card(borrower, "Kayak");
    await expect(request.getByText("(listing removed)")).toBeVisible();
    await expect(request.getByText("The listing was removed.")).toBeVisible();
  });

  await test.step("the kayak is gone from All tools", async () => {
    await borrower.goto("/tools");
    await expect(
      borrower.getByRole("heading", { level: 1, name: "All tools" }),
    ).toBeVisible();
    await expect(borrower.getByText("Loading…")).toHaveCount(0);
    await expect(card(borrower, "Kayak")).toHaveCount(0);
  });

  await test.step("the activity log records both", async () => {
    await admin.goto("/admin/activity");
    const rows = admin.getByRole("listitem");
    await expect(
      rows.filter({ hasText: /removed Kayak, listed by Eve/ }),
    ).toBeVisible();
    await expect(
      rows.filter({
        hasText:
          /cancelled a request for Kayak because the listing was removed/,
      }),
    ).toBeVisible();
  });
});
