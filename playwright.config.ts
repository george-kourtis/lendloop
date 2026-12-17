import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { defineConfig, devices } from "@playwright/test";

// Clerk keys and the E2E_*_EMAIL test users live in .env.local. Clerk's
// helpers call its API from the test runner, so it needs them too.
if (existsSync(".env.local")) loadEnvFile(".env.local");
// @clerk/testing loads dotenv, which prints an ad-style tip on every run.
process.env.DOTENV_CONFIG_QUIET ??= "true";
// The e2e Convex's URL and admin key, written by scripts/e2e-stack.sh.
if (existsSync(".env.e2e")) loadEnvFile(".env.e2e");

// The e2e app: its own `next dev`, beside the normal one on 3001, talking to
// the e2e stack (docker-compose.e2e.yml) instead of the dev database.
const PORT = 3002;
const baseURL = `http://localhost:${PORT}`;
const E2E_CONVEX_URL = "http://127.0.0.1:3310";

/**
 * End-to-end tests: the real Next.js app, Clerk sign-in, and the e2e stack's
 * Convex, n8n and Mailpit. Run with `npm run test:e2e`, which empties the
 * stack first. Backend rules are covered by the Vitest suite in tests/;
 * these check that the pages and automation wire them up.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // In CI: annotations on the PR, plus an HTML report with traces that the
  // workflow uploads when a test fails.
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  workers: 2,
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    // Signs each test user in once and saves the session to
    // playwright/.auth/ (e2e/auth.setup.ts). Specs opt in with storageState.
    { name: "setup", testMatch: /.*\.setup\.ts/ },
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"] },
      // @infra tests stop n8n or Mailpit: only in the infra project.
      grepInvert: /@infra|@phone-only/,
      dependencies: ["setup"],
    },
    {
      // UI changes are checked at 375px too (see AGENTS.md).
      name: "phone",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 375, height: 812 },
        isMobile: true,
        hasTouch: true,
      },
      // Flows that write data run once, on desktop: the phone run is about
      // layout, and a second pass would only double the emails and n8n runs.
      // @desktop-only: plain HTTP checks, no layout to see at 375px.
      grepInvert: /@writes|@infra|@desktop-only/,
      dependencies: ["setup"],
    },
    // Opt in with `npm run test:e2e:infra`: these stop services, so they
    // can't run beside the other tests.
    ...(process.env.E2E_INFRA
      ? [
          {
            name: "infra",
            use: { ...devices["Desktop Chrome"] },
            grep: /@infra/,
            dependencies: ["setup"],
          },
        ]
      : []),
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT}`,
    url: baseURL,
    // Always our own server: one on this port could be another project's,
    // or a LendLoop one talking to the dev database.
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      // Own build folder (so it can run beside `npm run dev`) and quieter
      // browser logs: see next.config.ts.
      LENDLOOP_E2E_APP: "1",
      NEXT_PUBLIC_CONVEX_URL: E2E_CONVEX_URL,
    },
  },
});
