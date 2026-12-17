// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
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

  it("rejects all three placeholder Clerk settings before provisioning", () => {
    const dir = fixture();
    copyFileSync(join(root, ".env.local.example"), join(dir, ".env.local"));
    const result = spawnSync("bash", [join(dir, "scripts/setup.sh")], {
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    for (const key of [
      "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
      "CLERK_SECRET_KEY",
      "CLERK_JWT_ISSUER_DOMAIN",
    ])
      expect(result.stderr).toContain(key);
    expect(result.stdout).not.toContain("Starting docker compose");
    expect(result.stdout).not.toContain("Creating .env.automation");
    expect(existsSync(join(dir, ".env.automation"))).toBe(false);
  });

  it("accepts quoted Clerk settings and rejects malformed issuers", () => {
    const dir = fixture();
    const file = join(dir, "clerk.env");
    const settings = [
      'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="pk_test_c3ludGhldGljJA=="',
      "CLERK_SECRET_KEY='sk_test_synthetic'",
    ];
    for (const [issuer, status] of [
      ["https://synthetic.clerk.accounts.dev", 0],
      ["http://synthetic.clerk.accounts.dev", 1],
      ["https://your-instance.clerk.accounts.dev", 1],
      ["https://user:password@synthetic.clerk.accounts.dev", 1],
    ] as const) {
      writeFileSync(
        file,
        [...settings, `CLERK_JWT_ISSUER_DOMAIN="${issuer}"`].join("\n"),
      );
      const result = spawnSync(
        process.execPath,
        [join(dir, "scripts/env-value.mjs"), file, "--validate-clerk"],
        { encoding: "utf8" },
      );
      expect(result.status, issuer).toBe(status);
      expect(result.stderr).not.toContain("sk_test_synthetic");
      expect(result.stderr).not.toContain("user:password");
    }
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

  it.each([true, false])(
    "waits for the registered webhook and reports readiness truthfully (ready=%s)",
    (ready) => {
      const dir = fixture();
      mkdirSync(join(dir, "bin"));
      writeFileSync(
        join(dir, ".env.automation"),
        "LENDLOOP_N8N_WEBHOOK_SECRET=\"inbound-fixture\"\nLENDLOOP_CONVEX_AUTOMATION_SECRET='outbound-fixture'\n",
      );
      // Docker is a fixture command: no service or user configuration is read.
      writeFileSync(
        join(dir, "bin/docker"),
        `#!/usr/bin/env bash
set -euo pipefail
echo "$*" >> "$FIXTURE_DIR/commands"
if [[ "$*" == *"sh -c"* ]]; then
  cat > "$FIXTURE_DIR/credentials.json"
elif [[ "$*" == *"node -e"* ]]; then
  count=0
  [ ! -f "$FIXTURE_DIR/probes" ] || count=$(cat "$FIXTURE_DIR/probes")
  count=$((count + 1))
  echo "$count" > "$FIXTURE_DIR/probes"
  # First readiness probe represents the startup 404; the next is a 401.
  [ "$FIXTURE_READY" = true ] && [ "$count" -ge 2 ]
fi
`,
        { mode: 0o755 },
      );
      writeFileSync(join(dir, "bin/sleep"), "#!/usr/bin/env bash\nexit 0\n", {
        mode: 0o755,
      });
      writeFileSync(
        join(dir, "bin/seq"),
        "#!/usr/bin/env bash\nprintf '1\\n2\\n'\n",
        {
          mode: 0o755,
        },
      );
      const result = spawnSync(
        "bash",
        [join(dir, "scripts/n8n-bootstrap.sh")],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            PATH: `${join(dir, "bin")}:${process.env.PATH ?? ""}`,
            FIXTURE_DIR: dir,
            FIXTURE_READY: String(ready),
            COMPOSE_FILE: "docker-compose.e2e.yml",
          },
        },
      );
      expect(result.status, result.stderr).toBe(ready ? 0 : 1);
      expect(readFileSync(join(dir, "probes"), "utf8").trim()).toBe("2");
      const commands = readFileSync(join(dir, "commands"), "utf8");
      expect(commands.indexOf("restart n8n")).toBeLessThan(
        commands.indexOf("exec -T n8n node -e"),
      );
      expect(commands).toContain("response.status === 401");
      if (ready) {
        expect(result.stdout).toContain("loan webhook is ready");
      } else {
        expect(result.stdout).not.toContain("loan webhook is ready");
        expect(result.stderr).toContain("loan webhook did not become ready");
      }
      const credentials = JSON.parse(
        readFileSync(join(dir, "credentials.json"), "utf8"),
      ) as { type: string; data: { hmacSecret?: string } }[];
      expect(
        credentials
          .filter((c) => c.type === "crypto")
          .map((c) => c.data.hmacSecret),
      ).toEqual(["outbound-fixture", "inbound-fixture"]);
    },
  );
});
