import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

/** The e2e stack (docker-compose.e2e.yml), never the dev one. */
const COMPOSE = ["compose", "-f", "docker-compose.e2e.yml"];

/** Points the Convex CLI at the e2e backend (.env.e2e, from e2e-stack.sh). */
function e2eConvexEnv(): NodeJS.ProcessEnv {
  const url = process.env.E2E_CONVEX_URL;
  const adminKey = process.env.E2E_CONVEX_ADMIN_KEY;
  if (!url || !adminKey) {
    throw new Error(
      "No .env.e2e: run the tests with npm run test:e2e (it sets up the e2e stack).",
    );
  }
  // The CLI prefers these over the dev values it reads from .env.local.
  return {
    ...process.env,
    CONVEX_SELF_HOSTED_URL: url,
    CONVEX_SELF_HOSTED_ADMIN_KEY: adminKey,
  };
}

/**
 * Runs a Convex function on the e2e backend with its admin key, like
 * `npx convex run demo:makeOverdue '{"loanId":"…"}'`. Internal functions
 * (the demo helpers, loans:expire) are callable this way only.
 */
export async function convexRun(
  name: string,
  args: Record<string, unknown> = {},
): Promise<string> {
  const { stdout } = await run(
    "npx",
    ["convex", "run", name, JSON.stringify(args)],
    { env: e2eConvexEnv() },
  );
  return stdout;
}

/**
 * Rows of a table on the e2e backend (`npx convex data`), parsed. For setup
 * checks, not assertions: tests should check what the pages show.
 */
export async function convexData(
  table: string,
  limit = 100,
): Promise<Record<string, unknown>[]> {
  const { stdout } = await run(
    "npx",
    [
      "convex",
      "data",
      table,
      "--limit",
      String(limit),
      "--format",
      "jsonLines",
    ],
    { env: e2eConvexEnv() },
  );
  return stdout
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/** The e2e services a test may stop, and how to tell they are back. */
const SERVICES = {
  n8n: "http://localhost:5679/healthz",
  mailpit: "http://localhost:8026/api/v1/info",
} as const;

/** Stops an e2e service (docker compose stop). */
export async function stopService(name: keyof typeof SERVICES): Promise<void> {
  await run("docker", [...COMPOSE, "stop", name], { timeout: 60_000 });
}

/** Starts an e2e service again and waits until it answers. */
export async function startService(name: keyof typeof SERVICES): Promise<void> {
  await run("docker", [...COMPOSE, "start", name], { timeout: 60_000 });
  const deadline = Date.now() + 60_000;
  for (;;) {
    const up = await fetch(SERVICES[name]).then(
      (res) => res.ok,
      () => false,
    );
    if (up) return;
    if (Date.now() > deadline) throw new Error(`${name} didn't come back.`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

/** The n8n workflow ids that scripts/n8n-bootstrap.sh imports. */
const WORKFLOWS = {
  dailyReminders: "lendloopOverdue1",
  adminDigest: "lendloopDigest01",
} as const;

/**
 * Runs an e2e n8n workflow now, as a CLI execution (like its schedule), and
 * waits for it to finish. Reminders and the digest cover the whole e2e
 * database, not just the test's rows.
 */
export async function runWorkflow(name: keyof typeof WORKFLOWS): Promise<void> {
  await run(
    "docker",
    [
      ...COMPOSE,
      "exec",
      "-T",
      // Avoids a port clash with the running n8n's task runner.
      "-e",
      "N8N_RUNNERS_BROKER_PORT=5690",
      "n8n",
      "n8n",
      "execute",
      `--id=${WORKFLOWS[name]}`,
    ],
    { timeout: 90_000 },
  );
}

/** The daily-reminders workflow (09:00 UTC), run now. */
export async function runDailyReminders(): Promise<void> {
  await runWorkflow("dailyReminders");
}
