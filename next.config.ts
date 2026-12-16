import type { NextConfig } from "next";

// Defence in depth for every page. No full Content-Security-Policy yet:
// Clerk loads scripts from its own domain, so a CSP needs Clerk's allowlist
// and testing (listed under production work in the README).
const securityHeaders = [
  // Nobody may embed LendLoop in a frame (clickjacking on Approve/Remove).
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

// Set by playwright.config.ts for the end-to-end app server.
const isE2eApp = process.env.LENDLOOP_E2E_APP === "1";

const nextConfig: NextConfig = {
  // Next.js allows one `next dev` per build folder, so the e2e server gets
  // its own and can run beside `npm run dev`.
  distDir: isE2eApp ? ".next-e2e" : ".next",
  // The e2e server forwards only browser errors to the test output (not
  // warnings such as Clerk's "development keys" notice on every page).
  logging: { browserToTerminal: isE2eApp ? "error" : "warn" },
  poweredByHeader: false, // don't advertise the framework (X-Powered-By)
  // AGENTS.md is written by hand: `next dev` must not add its managed
  // blocks (agent rules, upgrade reminders) to it.
  agentRules: false,
  experimental: { agentUpgrade: false },
  headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // All app data is loaded client-side through Convex's realtime subscriptions,
  // so the server-side caching features (cacheComponents) are not needed.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
