import { expect, test } from "./fixtures";
import {
  approveRequest,
  card,
  listTool,
  removeTool,
  requestTool,
} from "./loans";

// A tool can't be edited while it has an approved loan: the borrower's loan
// card and reminder emails show the tool's current name. Tagged @writes: it
// creates and removes its own tool, so it runs on one project only.
test("a tool with an approved loan can't be edited until it is returned @writes", async ({
  lender,
  borrower,
}) => {
  const toolName = `E2E ladder ${Date.now()}`;
  try {
    await test.step("a pending request doesn't lock editing", async () => {
      await listTool(lender, toolName);
      await requestTool(borrower, toolName);
      await lender.goto("/listings");
      const edit = card(lender, toolName).getByRole("button", {
        name: "Edit",
      });
      await expect(edit).not.toHaveAttribute("aria-disabled", "true");
    });

    await test.step("once approved, Edit is locked and says why", async () => {
      await approveRequest(lender, toolName);
      await lender.goto("/listings");
      const listing = card(lender, toolName);
      const edit = listing.getByRole("button", { name: "Edit" });
      await expect(edit).toHaveAttribute("aria-disabled", "true");
      await expect(edit).toHaveAccessibleDescription(
        "You can edit it once its approved loan is returned or cancelled.",
      );
      // Still focusable, so keyboard users hear the reason; a click does
      // nothing. `force`: Playwright won't click an aria-disabled button.
      await edit.click({ force: true });
      await expect(
        listing.getByRole("button", { name: "Save changes" }),
      ).toHaveCount(0);
    });

    await test.step("the borrower's loan keeps the tool's name", async () => {
      await borrower.goto("/requests");
      await expect(card(borrower, toolName)).toBeVisible();
    });

    await test.step("after the return, Edit works again", async () => {
      await lender.goto("/incoming");
      const loan = card(lender, toolName);
      await loan.getByRole("button", { name: "Mark as returned" }).click();
      await loan.getByRole("button", { name: "Yes, it's back" }).click();
      await expect(
        loan.getByRole("button", { name: "Mark as returned" }),
      ).toHaveCount(0);

      await lender.goto("/listings");
      const edit = card(lender, toolName).getByRole("button", {
        name: "Edit",
      });
      await expect(edit).not.toHaveAttribute("aria-disabled", "true");
    });
  } finally {
    await removeTool(lender, toolName);
  }
});
