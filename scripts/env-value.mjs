// Share Node's dotenv parser across setup scripts. Never source user-supplied
// dotenv files as shell code, or pass their quoting through as secret bytes.
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const [file, key] = process.argv.slice(2);
if (!file || !key) {
  console.error(
    "Usage: node scripts/env-value.mjs <file> <key|--validate-clerk>",
  );
  process.exit(1);
}

if (!existsSync(file)) {
  console.error(`${file} is missing (run npm run setup).`);
  process.exit(1);
}
const values = parseEnv(readFileSync(file, "utf8"));
if (key === "--validate-clerk") {
  const placeholder =
    /replace[-_]?me|your[-_]?instance|placeholder|[<>]|\.{3}/i;
  const invalid = [];
  for (const [name, prefix] of [
    ["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "pk"],
    ["CLERK_SECRET_KEY", "sk"],
  ]) {
    const value = values[name] ?? "";
    if (
      !new RegExp(`^${prefix}_(test|live)_[A-Za-z0-9_+/=-]+$`).test(value) ||
      placeholder.test(value)
    ) {
      invalid.push(name);
    }
  }
  const issuer = values.CLERK_JWT_ISSUER_DOMAIN ?? "";
  let validIssuer = false;
  try {
    const url = new URL(issuer);
    validIssuer =
      url.protocol === "https:" &&
      url.hostname.includes(".") &&
      !url.username &&
      !url.password &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash &&
      !placeholder.test(issuer);
  } catch {
    // Missing or malformed issuer: report its name, never its value.
  }
  if (!validIssuer) invalid.push("CLERK_JWT_ISSUER_DOMAIN");
  if (invalid.length > 0) {
    console.error(
      `Add valid Clerk settings in ${file}: ${invalid.join(", ")} (README: Clerk setup).`,
    );
    process.exitCode = 1;
  }
} else {
  process.stdout.write(values[key] ?? "");
}
