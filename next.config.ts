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

const nextConfig: NextConfig = {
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
