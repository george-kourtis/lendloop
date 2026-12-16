import { expect, test } from "@playwright/test";

test("the landing page invites visitors to sign in", async ({ page }) => {
  await page.goto("/");

  await expect(
    page.getByRole("heading", { level: 1, name: "LendLoop" }),
  ).toBeVisible();
  await expect(
    page.getByText("Borrow what you need. Lend what you don't"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Sign in to lend or borrow" }),
  ).toBeVisible();
});

test("signed-out visitors are sent to sign-in from app pages", async ({
  page,
}) => {
  for (const path of ["/tools", "/requests", "/admin"]) {
    await page.goto(path);
    // auth.protect() redirects to Clerk's hosted sign-in page.
    await expect(page).toHaveURL(/sign-in/);
  }
});
