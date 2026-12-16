import { expect, type Locator, type Page } from "@playwright/test";

/** The card for `toolName` in a list of tool or loan cards. */
export function card(page: Page | Locator, toolName: string) {
  return page.getByRole("listitem").filter({ hasText: toolName });
}

/** Lists a new tool from My listings. */
export async function listTool(
  lender: Page,
  toolName: string,
  description?: string,
) {
  await lender.goto("/listings");
  // The panel starts open only for someone with no tools yet.
  await expect(lender.getByText("Loading…")).toHaveCount(0);
  const toggle = lender.getByRole("button", { name: "List a tool" });
  if ((await toggle.getAttribute("aria-expanded")) === "false") {
    await toggle.click();
  }
  const form = lender.getByRole("form", { name: "List a tool" });
  await form.getByLabel("Name").fill(toolName);
  if (description) await form.getByLabel("Description").fill(description);
  await form.getByRole("button", { name: "List tool" }).click();
  // The confirmation sits just outside the form, so it survives the reset.
  const listed = lender
    .getByRole("status")
    .filter({ hasText: `${toolName} is listed.` });
  await expect(listed.or(rateLimited(lender, "listed"))).toBeVisible();
  await failIfRateLimited(lender, "listed");
}

/**
 * The app's hourly limits (MAX_LISTINGS_PER_HOUR, MAX_REQUESTS_PER_HOUR) also
 * apply to the test users, so many runs within an hour hit them. Say so
 * plainly instead of timing out on a missing confirmation.
 */
function rateLimited(page: Page, verb: "listed" | "sent") {
  return page.getByRole("alert").filter({
    hasText: `You've ${verb} a lot of`,
  });
}

async function failIfRateLimited(page: Page, verb: "listed" | "sent") {
  if (await rateLimited(page, verb).isVisible()) {
    throw new Error(
      `The test user hit the app's hourly limit ("You've ${verb} a lot of …"). ` +
        "Wait up to an hour, or see README > End-to-end tests.",
    );
  }
}

/** Requests the tool from All tools, for today (the form's default). */
export async function requestTool(borrower: Page, toolName: string) {
  await borrower.goto("/tools");
  const tool = card(borrower, toolName);
  await tool.getByRole("button", { name: "Request to borrow" }).click();
  await borrower
    .getByRole("form", { name: `Request to borrow ${toolName}` })
    .getByRole("button", { name: "Send request" })
    .click();
  const pending = tool.getByText("Request pending.");
  await expect(pending.or(rateLimited(borrower, "sent"))).toBeVisible();
  await failIfRateLimited(borrower, "sent");
}

/** Approves the request from Incoming requests. */
export async function approveRequest(lender: Page, toolName: string) {
  await lender.goto("/incoming");
  await card(lender, toolName).getByRole("button", { name: "Approve" }).click();
  await expect(
    card(lender, toolName).getByRole("button", { name: "Mark as returned" }),
  ).toBeVisible();
}

/**
 * Removes a test tool, marking its loan returned first if it is out. Call it
 * in `finally`, so a failed test doesn't leave a tool (or an overdue loan
 * that every later reminder run would email about) behind.
 */
export async function removeTool(lender: Page, toolName: string) {
  await lender.goto("/incoming");
  await expect(lender.getByText("Loading…")).toHaveCount(0);
  const loan = card(lender, toolName);
  const returned = loan.getByRole("button", { name: "Mark as returned" });
  if ((await returned.count()) > 0) {
    await returned.click();
    await loan.getByRole("button", { name: "Yes, it's back" }).click();
    await expect(returned).toHaveCount(0);
  }

  await lender.goto("/listings");
  await expect(lender.getByText("Loading…")).toHaveCount(0);
  const listing = card(lender, toolName);
  if ((await listing.count()) === 0) return;
  await listing.getByRole("button", { name: "Delete" }).click();
  await listing.getByRole("button", { name: "Yes, delete" }).click();
  await expect(listing).toHaveCount(0);
}
