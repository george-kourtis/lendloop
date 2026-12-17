// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { afterEach, describe, expect, it } from "vitest";

const root = join(__dirname, "..");
const temporary: string[] = [];

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "lendloop-setup-test-"));
  temporary.push(dir);
  mkdirSync(join(dir, "scripts"));
  for (const script of ["env-value.mjs", "setup.sh", "n8n-bootstrap.sh"])
    copyFileSync(join(root, "scripts", script), join(dir, "scripts", script));
  return dir;
}

afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true });
});

describe("setup dotenv handling", () => {
  it("uses the same parsed bytes for quoted values, comments and literal shell text", () => {
    const dir = fixture();
    const file = join(dir, "fixture.env");
    const source = [
      'DOUBLE="shared-secret" # comment',
      "SINGLE='a # b = c'",
      'export EXPORTED = "value with spaces"',
      "LITERAL='$(touch should-not-exist)'",
      "EMPTY=",
    ].join("\n");
    writeFileSync(file, source);
    for (const [key, value] of Object.entries(parseEnv(source))) {
      const actual = execFileSync(
        process.execPath,
        [join(dir, "scripts/env-value.mjs"), file, key],
        { encoding: "utf8", cwd: dir },
      );
      expect(actual, key).toBe(value);
    }
    expect(existsSync(join(dir, "should-not-exist"))).toBe(false);
  });
});

describe("n8n bootstrap readiness", () => {
  it("names a missing secrets file instead of printing a stack trace", () => {
    const dir = fixture();
    const result = spawnSync("bash", [join(dir, "scripts/n8n-bootstrap.sh")], {
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      ".env.automation is missing (run npm run setup).",
    );
    expect(result.stderr).not.toMatch(/^\s+at /m);
  });
});
