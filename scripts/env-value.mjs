// Share Node's dotenv parser across setup scripts. Never source user-supplied
// dotenv files as shell code, or pass their quoting through as secret bytes.
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const [file, key] = process.argv.slice(2);
if (!file || !key) {
  console.error("Usage: node scripts/env-value.mjs <file> <key>");
  process.exit(1);
}

if (!existsSync(file)) {
  console.error(`${file} is missing (run npm run setup).`);
  process.exit(1);
}
const values = parseEnv(readFileSync(file, "utf8"));
process.stdout.write(values[key] ?? "");
