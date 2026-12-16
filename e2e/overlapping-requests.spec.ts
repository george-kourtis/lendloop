import { expect, test } from "./fixtures";
import { card } from "./loans";

// Uses seeded data (demo:seed in auth.setup.ts): the admin's Cordless drill
// has pending requests from Carol (days 2-4), Dan (days 3-5, overlapping
// Carol's) and Eve (days 10-12). No other test touches the drill's loans.
//
// @writes: approving changes seeded rows, so desktop only.
test("approving a request warns about, then declines, the overlapping one @writes", async ({
  lender,
}) => {
  await lender.goto("/incoming");
  const drill = card(lender, "Cordless drill");
  const carol = drill.filter({ hasText: "Borrower: Carol" });
  const dan = drill.filter({ hasText: "Borrower: Dan" });
  const eve = drill.filter({ hasText: "Borrower: Eve" });

  await test.step("Approve asks first, naming the overlap", async () => {
    await carol.getByRole("button", { name: "Approve" }).click();
    const warning = carol.getByRole("group", {
      name: "Approving will decline 1 other overlapping request.",
    });
    await expect(warning).toBeVisible();
    await warning.getByRole("button", { name: "Approve anyway" }).click();
  });

  await test.step("Carol's is approved and Dan's auto-declined", async () => {
    await expect(carol.getByText("Approved", { exact: true })).toBeVisible();
    await expect(dan.getByText("Declined", { exact: true })).toBeVisible();
    await expect(
      dan.getByText("Another request for these dates was approved."),
    ).toBeVisible();
    await expect(dan.getByRole("button", { name: "Approve" })).toHaveCount(0);
  });

  await test.step("Eve's request, on other dates, still waits", async () => {
    await expect(eve.getByRole("button", { name: "Approve" })).toBeVisible();
  });
});
