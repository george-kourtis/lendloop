import { expect, test } from "./fixtures";
import {
  approveRequest,
  card,
  listTool,
  removeTool,
  requestTool,
} from "./loans";

// Tagged @writes: it creates and removes real rows, so it runs on one project
// only (see playwright.config.ts).
test("a neighbour borrows a tool and brings it back @writes", async ({
  lender,
  borrower,
}) => {
  const toolName = `E2E drill ${Date.now()}`;
  try {
    await test.step("the lender lists a tool", () =>
      listTool(lender, toolName));
    await test.step("the borrower asks to borrow it today", () =>
      requestTool(borrower, toolName));
    await test.step("the lender approves the request", () =>
      approveRequest(lender, toolName));

    await test.step("the borrower sees it approved", async () => {
      await borrower.goto("/requests");
      await expect(
        card(borrower, toolName).getByText("Approved", { exact: true }),
      ).toBeVisible();
    });

    await test.step("the lender marks it returned", async () => {
      const loan = card(lender, toolName);
      await loan.getByRole("button", { name: "Mark as returned" }).click();
      await loan.getByRole("button", { name: "Yes, it's back" }).click();
      await expect(
        loan.getByRole("button", { name: "Mark as returned" }),
      ).toHaveCount(0);
    });
  } finally {
    await removeTool(lender, toolName);
  }
});
