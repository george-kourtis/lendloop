import { test as base, type Page } from "@playwright/test";
import { PAGE_SIZE } from "../convex/lib/constants";
import { sessionFile } from "./auth";
import { expect, test } from "./fixtures";
import { card, listTool, removeTool, requestTool } from "./loans";
import { seededLoanId } from "./seeded";

/*
 * Member pages. Read-only tests use seeded rows that no test changes:
 * Stand mixer (Eve's, kitchen; the admin's declined request), Belt sander
 * (Carol's; the admin's returned loan), the Cordless drill and the filler
 * tools. @writes tests use their own uniquely named tools.
 */

/** The cards in the All tools list (not the page's other list items). */
const toolCards = (page: Page) =>
  page.locator('section[aria-labelledby="tools-heading"] li');

test.describe("as the borrower", () => {
  test.use({ storageState: sessionFile("borrower") });

  test("the category filter narrows All tools", async ({ page }) => {
    await page.goto("/tools");
    // Other tests' new listings may push the drill past the first page.
    await expect(toolCards(page).first()).toBeVisible();
    await page.getByLabel("Category").selectOption({ label: "Kitchen" });
    await expect(card(page, "Stand mixer")).toBeVisible();
    await expect(card(page, "Cordless drill")).toHaveCount(0);
    await expect(card(page, "Filler tool 001")).toHaveCount(0);
  });

  test("searching by name keeps focus and is kept in the URL", async ({
    page,
  }) => {
    await page.goto("/tools");
    await expect(toolCards(page).first()).toBeVisible();
    const box = page.getByRole("searchbox", { name: "Name" });
    // Searches once typing pauses, without pressing Enter.
    await box.fill("Stand mixer");
    await expect(card(page, "Cordless drill")).toHaveCount(0);
    await expect(card(page, "Stand mixer")).toBeVisible();
    await expect(page).toHaveURL(/[?&]q=Stand(\+|%20)mixer/);
    await expect(box).toBeFocused();
    // Emptying the box shows everything again, and typing carries on.
    await box.clear();
    await expect(toolCards(page)).toHaveCount(PAGE_SIZE.tools);
    await expect(box).toBeFocused();
    await page.keyboard.type("drill");
    await expect(box).toHaveValue("drill");
  });

  test("All tools loads a page at a time", async ({ page }) => {
    await page.goto("/tools");
    // Seeded with more tools than a page holds (auth.setup.ts).
    await expect(toolCards(page)).toHaveCount(PAGE_SIZE.tools);
    await page.getByRole("button", { name: "Load more tools" }).click();
    await expect
      .poll(() => toolCards(page).count())
      .toBeGreaterThan(PAGE_SIZE.tools);
  });
});

test.describe("as the admin, on their own requests", () => {
  test.use({ storageState: sessionFile("admin") });

  test("tabs narrow My requests and are kept in the URL", async ({ page }) => {
    await page.goto("/requests?section=history");
    const tabs = page.getByRole("navigation", { name: "Filter loans" });
    await expect(tabs.getByRole("link", { name: /^History/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(card(page, "Stand mixer")).toBeVisible();
    await expect(card(page, "Belt sander")).toBeVisible();

    await tabs.getByRole("link", { name: /^Waiting for the lender/ }).click();
    await expect(page).toHaveURL(/section=waiting/);
    await expect(card(page, "Belt sander")).toHaveCount(0);
  });

  test("a link to a loan pins its card on top and focuses it", async ({
    page,
  }) => {
    const loanId = await seededLoanId("Belt sander");
    // A tab the loan isn't in: the pinned card shows whatever the tab.
    await page.goto(`/requests?loan=${loanId}&section=waiting`);
    const pinned = page.getByRole("region", { name: "From your email" });
    const sander = card(pinned, "Belt sander");
    await expect(sander).toBeInViewport();
    await expect(sander).toBeFocused();
    const tabs = page.getByRole("navigation", { name: "Filter loans" });
    await expect(
      tabs.getByRole("link", { name: /^Waiting for the lender/ }),
    ).toHaveAttribute("aria-current", "page");

    // Dismiss keeps the tab; the loan is back in its own group (History).
    await pinned.getByRole("link", { name: "Dismiss" }).click();
    await expect(page).toHaveURL(/\/requests\?section=waiting$/);
    await expect(pinned).toHaveCount(0);
    await tabs.getByRole("link", { name: /^History/ }).click();
    await expect(card(page, "Belt sander")).toBeVisible();
  });
});

/**
 * The public list on the home page. It is newest first, so the oldest seeded
 * tool ("Filler tool 001", listed before the rest) is the end of the list.
 * How much the first screenful holds depends on PAGE_SIZE.publicTools and on
 * how many tools are on loan: with a big page it can be everything, and then
 * there is no "Show more tools" button.
 */
function publicList(page: Page) {
  const list = page.locator('section[aria-labelledby="available-tools"]');
  return {
    list,
    cards: list.locator("li"),
    more: page.getByRole("button", { name: "Show more tools" }),
    end: list.getByText("Filler tool 001", { exact: true }),
  };
}

/** Waits until the first screenful is in: the button, or the whole list. */
async function settled(page: Page) {
  const { more, end } = publicList(page);
  await expect(more.or(end).first()).toBeVisible();
}

base.describe("signed out", () => {
  base(
    "the home page lists available tools a page at a time",
    async ({ page }) => {
      await page.goto("/");
      const { cards, more, end } = publicList(page);
      await settled(page);
      const shown = await cards.count();

      if (await more.isVisible()) {
        // More than a screenful: at least a page shows, and more loads.
        expect(shown).toBeGreaterThanOrEqual(PAGE_SIZE.publicTools);
        await more.click();
        await expect.poll(() => cards.count()).toBeGreaterThan(shown);
      } else {
        // It all fit: nothing to load, and the list reaches its end.
        await expect(end).toBeVisible();
      }
    },
  );

  base(
    "the home page shows only tools free today, and no people",
    async ({ page }) => {
      await page.goto("/");
      const { list, cards, more, end } = publicList(page);
      await settled(page);
      // Open every page, so "not listed" means not listed anywhere.
      while (!(await end.isVisible())) {
        const shown = await cards.count();
        await more.click();
        await expect.poll(() => cards.count()).toBeGreaterThan(shown);
      }
      await expect(list.getByText("Cordless drill")).toBeVisible();
      // Both are out on loan today (seeded approved loans).
      await expect(list.getByText("Four-person tent")).toHaveCount(0);
      await expect(list.getByText("Pressure washer")).toHaveCount(0);
      // Data minimisation: no owners on the public list.
      await expect(list).not.toContainText(/\b(Carol|Dan|Eve)\b/);
    },
  );
});

test("editing a listing updates it everywhere @writes", async ({
  lender,
  borrower,
}) => {
  const original = `E2E rake ${Date.now()}`;
  const edited = `${original} (edited)`;
  try {
    await listTool(lender, original);
    const listing = card(lender, original);
    await listing.getByRole("button", { name: "Edit" }).click();
    const form = lender.getByRole("form", { name: `Edit ${original}` });
    await form.getByLabel("Name").fill(edited);
    await form.getByLabel("Short description").fill("Leaf rake, wide head.");
    await form.getByRole("button", { name: "Save changes" }).click();

    await expect(card(lender, edited)).toContainText("Leaf rake, wide head.");
    await borrower.goto("/tools");
    await expect(card(borrower, edited)).toContainText("Leaf rake, wide head.");
  } finally {
    await removeTool(lender, edited);
    await removeTool(lender, original);
  }
});

// The borrower lends here, so the admin's own (busy) Incoming count isn't
// involved.
test("the Incoming link counts requests waiting for a decision @writes", async ({
  lender: admin,
  borrower: owner,
}) => {
  const toolName = `E2E hedge trimmer ${Date.now()}`;
  const waiting = owner.getByRole("link", {
    name: /Incoming requests.*1 waiting for your decision/,
  });
  try {
    await listTool(owner, toolName);
    await expect(waiting).toHaveCount(0);

    await requestTool(admin, toolName);
    await expect(waiting).toBeVisible();

    await owner.goto("/incoming");
    const request = card(owner, toolName);
    await request.getByRole("button", { name: "Decline" }).click();
    await request.getByRole("button", { name: "Yes, decline" }).click();
    await expect(
      owner.getByRole("link", { name: /Incoming requests/ }),
    ).not.toContainText("waiting");
  } finally {
    await removeTool(owner, toolName);
  }
});
