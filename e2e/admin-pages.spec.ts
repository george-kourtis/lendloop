import { sessionFile } from "./auth";
import { expect, test } from "./fixtures";
import { card } from "./loans";
import { seededLoanId } from "./seeded";

/*
 * Admin pages, as the admin test user. Read-only tests use seeded rows no
 * test changes (the members, Carol's Belt sander loan). The Trusted Lender
 * test owns Dan's badge.
 */

test.describe("read-only", () => {
  test.use({ storageState: sessionFile("admin") });

  test("the overview counts every member", async ({ page }) => {
    await page.goto("/admin");
    // Two test users and the three seeded neighbours; no test adds members.
    const members = page.getByRole("link", { name: /^Members/ });
    await expect(members.locator("p").first()).toHaveText(/^Members\s*5$/);
  });

  // Sorting is off while searching, so the two are checked apart. Eve is
  // never a Trusted Lender; Carol is seeded as one.
  test("member filters live in the URL and survive a reload", async ({
    page,
  }) => {
    await page.goto("/admin/members");
    // Back to back, with no wait: the second change must not undo the first.
    await page.getByLabel("Show").selectOption({ label: "Trusted Lenders" });
    await page.getByLabel("Sort").selectOption({ label: "Name A–Z" });
    await expect(page).toHaveURL(/[?&]sort=name\b/);
    await expect(page).toHaveURL(/[?&]show=trusted\b/);

    await page.reload();
    await expect(page.getByLabel("Show")).toHaveValue("trusted");
    await expect(page.getByLabel("Sort")).toHaveValue("name");
    await expect(card(page, "Carol")).toBeVisible();
    await expect(card(page, "Eve")).toHaveCount(0);
  });

  test("member search lives in the URL and survives a reload", async ({
    page,
  }) => {
    await page.goto("/admin/members");
    await page.getByLabel("Search members").fill("Carol");
    await expect(page).toHaveURL(/[?&]q=Carol\b/);

    await page.reload();
    await expect(page.getByLabel("Search members")).toHaveValue("Carol");
    await expect(card(page, "Carol")).toBeVisible();
    await expect(card(page, "Eve")).toHaveCount(0);
  });

  test("the activity log shows one loan's history by its ID", async ({
    page,
  }) => {
    const loanId = await seededLoanId("Belt sander");
    await page.goto(`/admin/activity?q=${loanId}`);
    const rows = page.locator("ol > li");
    await expect(rows.first()).toBeVisible();
    for (const row of await rows.all()) {
      await expect(row).toContainText("Belt sander");
    }
    await expect(
      rows.filter({ hasText: /marked Belt sander returned/ }),
    ).toHaveCount(1);

    await page.getByLabel("Type").selectOption({ label: "Loans" });
    await expect(page).toHaveURL(/[?&]type=loans\b/);
    await expect(
      rows.filter({ hasText: /marked Belt sander returned/ }),
    ).toHaveCount(1);
  });
});

test("marking a Trusted Lender shows the badge on their listings @writes", async ({
  lender: admin,
  borrower,
}) => {
  await admin.goto("/admin/members?q=Dan");
  const mark = admin.getByRole("button", {
    name: "Mark Dan as Trusted Lender",
  });
  const unmark = admin.getByRole("button", {
    name: "Remove Dan as Trusted Lender",
  });
  try {
    await mark.click();
    await expect(
      admin
        .getByRole("status")
        .filter({ hasText: "Dan is now a Trusted Lender." }),
    ).toBeVisible();
    await expect(unmark).toBeVisible();

    await borrower.goto("/tools");
    await borrower.getByLabel("Category").selectOption({ label: "Hand tools" });
    await expect(card(borrower, "Tile cutter")).toContainText("Trusted Lender");
  } finally {
    if (await unmark.isVisible()) await unmark.click();
    await expect(mark).toBeVisible();
  }
});
