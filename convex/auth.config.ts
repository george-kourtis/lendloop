import type { AuthConfig } from "convex/server";
import { env } from "./_generated/server";

const issuerDomain = env.CLERK_JWT_ISSUER_DOMAIN;
if (!issuerDomain) {
  throw new Error(
    "CLERK_JWT_ISSUER_DOMAIN is not set: npx convex env set CLERK_JWT_ISSUER_DOMAIN <your Clerk issuer URL>",
  );
}

// Convex verifies Clerk-issued JWTs (audience "convex")
// against the issuer's public keys. See README "Clerk setup".
export default {
  providers: [
    {
      domain: issuerDomain,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
