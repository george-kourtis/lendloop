import type { Page } from "@playwright/test";
import { sessionFile } from "./auth";
import { expect, test } from "./fixtures";
import { listTool, removeTool, requestTool } from "./loans";
import { LIMITS } from "../convex/lib/constants";

/*
 * Phone layout (375px project only): nothing scrolls sideways, and the fixed
 * tab bar never covers the end of the page. Read-only, as the admin, who
 * can open every page.
 */

const PAGES = [
  "/tools",
  "/listings",
  "/requests",
  "/incoming",
  "/admin",
  "/admin/members",
  "/admin/listings",
  "/admin/loans",
  "/admin/activity",
];

test.use({ storageState: sessionFile("admin") });

/** How far the page scrolls sideways (0 when it fits). */
function sidewaysOverflow(page: Page) {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
}

// Tagged so only the phone project runs it (playwright.config.ts).
test.describe("phone layout", { tag: "@phone-only" }, () => {
  for (const path of PAGES) {
    test(`${path} fits the screen and clears the tab bar`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByText("Loading…")).toHaveCount(0);

      await test.step("no sideways scrolling", async () => {
        expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
      });

      await test.step("the end of the page is above the tab bar", async () => {
        const tabBar = page.getByRole("navigation", { name: "Main" });
        await expect(tabBar).toBeVisible();
        await page.evaluate(() =>
          window.scrollTo(0, document.documentElement.scrollHeight),
        );
        const barTop = (await tabBar.boundingBox())?.y;
        // main's direct children: deeper elements may be clipped (a collapsed
        // panel), so their boxes can reach past what is actually shown.
        const contentBottom = await page
          .locator("main")
          .evaluate((main) =>
            Math.max(
              ...Array.from(main.children, (el) =>
                el.getClientRects().length > 0
                  ? el.getBoundingClientRect().bottom
                  : 0,
              ),
            ),
          );
        expect(barTop).toBeDefined();
        expect(contentBottom).toBeLessThanOrEqual(Number(barTop));
      });
    });
  }
});

// Writes (a listing and a request), but only here: the desktop run has no
// narrow screen for long words to break. Setup goes through the desktop-sized
// lender and borrower; the checks use the 375px `page` and borrower.
test(
  "the longest names and descriptions wrap instead of widening the page",
  { tag: "@phone-only" },
  async ({ page, lender, borrower }) => {
    // Setup, seven pages and cleanup: more than the default 30 s.
    test.setTimeout(90_000);
    // One unbroken word each, at the maximum length the server accepts.
    const prefix = `E2E${Date.now()}`;
    const name = prefix + "W".repeat(LIMITS.toolName - prefix.length);
    const description = "D".repeat(LIMITS.description);
    try {
      await listTool(lender, name, description);
      await requestTool(borrower, name);
      await borrower.setViewportSize({ width: 375, height: 812 });

      const pages: [Page, string][] = [
        [page, "/listings"],
        [page, "/incoming"],
        [page, "/admin/listings"],
        [page, "/admin/loans"],
        [page, "/admin/activity"],
        [borrower, "/tools"],
        [borrower, "/requests"],
      ];
      for (const [p, path] of pages) {
        await test.step(path, async () => {
          await p.goto(path);
          await expect(p.getByText(prefix).first()).toBeVisible();
          await expect(p.getByText("Loading…")).toHaveCount(0);
          expect(await sidewaysOverflow(p)).toBeLessThanOrEqual(0);
        });
      }
    } finally {
      await removeTool(lender, name);
    }
  },
);
