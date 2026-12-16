import { expect, test } from "@playwright/test";
import { sessionFile } from "./auth";

test.describe("as a member", () => {
  test.use({ storageState: sessionFile("borrower") });

  test("gets no Admin link and is turned away from /admin", async ({
    page,
  }) => {
    await page.goto("/tools");
    await expect(
      page.getByRole("heading", { level: 1, name: "All tools" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Admin" })).toHaveCount(0);

    await page.goto("/admin");
    await expect(page.getByText("This page is for admins only.")).toBeVisible();
  });
});

test.describe("as an admin", () => {
  test.use({ storageState: sessionFile("admin") });

  test("reaches the admin overview", async ({ page }) => {
    await page.goto("/admin");

    await expect(
      page.getByRole("heading", { level: 1, name: "Admin" }),
    ).toBeVisible();
    await expect(page.getByText("This page is for admins only.")).toHaveCount(
      0,
    );
  });
});
