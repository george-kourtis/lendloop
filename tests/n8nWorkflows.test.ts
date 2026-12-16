// @vitest-environment node
// The exported n8n workflows are code too: a bad hand edit (renamed node,
// pinned data, a pasted secret) would otherwise only show up at runtime.
import * as crypto from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LOAN_EVENTS, REMINDER_TYPES } from "../convex/lib/constants";

type Node = {
  id: string;
  name: string;
  type: string;
  parameters: Record<string, unknown>;
  credentials?: Record<string, Record<string, unknown>>;
  retryOnFail?: boolean;
};
type Workflow = {
  id: string;
  name: string;
  active: boolean;
  nodes: Node[];
  connections: Record<
    string,
    Record<string, ({ node: string } | null)[][] | undefined>
  >;
  settings: { errorWorkflow?: string };
  pinData?: Record<string, unknown>;
};

const dir = join(__dirname, "..", "n8n", "workflows");
const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
const texts = files.map((f) => readFileSync(join(dir, f), "utf8"));
const raw = Object.fromEntries(files.map((f, i) => [f, texts[i]]));
const workflows = Object.fromEntries(
  files.map((f, i) => [f, JSON.parse(texts[i] ?? "") as Workflow]),
);
/** The workflow (and its raw text) exported as `file`. */
function byFile(file: string) {
  const w = workflows[file];
  const text = raw[file];
  if (!w || !text) throw new Error(`missing workflow ${file}`);
  return { w, text };
}
const read = (path: string) =>
  readFileSync(join(__dirname, "..", path), "utf8");

const errorWorkflowId = Object.values(workflows).find((w) =>
  w.nodes.some((n) => n.type === "n8n-nodes-base.errorTrigger"),
)?.id;

describe("exported n8n workflows", () => {
  it("includes the two required workflows and an error workflow", () => {
    expect(files).toEqual(
      expect.arrayContaining([
        "loan-event-notifications.json",
        "daily-reminders.json",
        "error-alerts.json",
      ]),
    );
    expect(errorWorkflowId).toBeTruthy();
  });

  it("has unique workflow ids that the bootstrap script publishes", () => {
    const ids = Object.values(workflows).map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
    const bootstrap = read("scripts/n8n-bootstrap.sh");
    for (const id of ids) expect(bootstrap).toContain(id);
  });

  describe.each(files)("%s", (file) => {
    const { w, text } = byFile(file);
    const names = new Set(w.nodes.map((n) => n.name));

    it("is exported inactive, without pinned data or instance metadata", () => {
      expect(w.active).toBe(false);
      expect(w.pinData ?? {}).toEqual({});
      for (const key of ["instanceId", "shared", "homeProject", "meta"])
        expect(w).not.toHaveProperty(key);
    });

    it("has unique node ids and names, and connections to real nodes", () => {
      expect(new Set(w.nodes.map((n) => n.id)).size).toBe(w.nodes.length);
      expect(names.size).toBe(w.nodes.length);
      for (const [from, outputs] of Object.entries(w.connections)) {
        expect(names).toContain(from);
        for (const branches of Object.values(outputs))
          for (const branch of branches ?? [])
            for (const target of branch)
              if (target) expect(names).toContain(target.node);
      }
    });

    it("routes failures to the error workflow (except the error workflow itself)", () => {
      if (w.id === errorWorkflowId) {
        expect(w.settings.errorWorkflow).toBeUndefined();
      } else {
        expect(w.settings.errorWorkflow).toBe(errorWorkflowId);
      }
    });

    it("retries every HTTP call to Convex", () => {
      for (const n of w.nodes.filter(
        (n) => n.type === "n8n-nodes-base.httpRequest",
      ))
        expect(n.retryOnFail, n.name).toBe(true);
    });

    it("references credentials by id and name only", () => {
      for (const n of w.nodes)
        for (const cred of Object.values(n.credentials ?? {}))
          expect(Object.keys(cred).sort()).toEqual(["id", "name"]);
    });

    it("contains no secrets or personal emails", () => {
      expect(text).not.toMatch(/[0-9a-f]{32,}/i);
      expect(text).not.toMatch(
        /"(password|apiKey|token|secret|accessToken)"\s*:\s*"[^"]/i,
      );
      const emails = text.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? [];
      for (const email of emails) expect(email).toMatch(/@lendloop\.local$/);
    });

    it("only calls Convex routes that exist", () => {
      const http = read("convex/http.ts");
      for (const [, path] of text.matchAll(/\/automation\/([a-z-]+)/g))
        expect(http).toContain(`signedRoute("/automation/${path}"`);
    });

    it("signs each Convex request for the endpoint it calls", () => {
      // Convex checks the signature against "POST <path>" (lib/hmac.ts), so
      // a request signed for another endpoint would be refused with 401.
      const signedFor = w.nodes.flatMap((n) => {
        const code = (n.parameters as { jsCode?: string }).jsCode ?? "";
        const m = /const target = 'POST (\/automation\/[a-z-]+)'/.exec(code);
        return m?.[1] ? [m[1]] : [];
      });
      const called = w.nodes.flatMap((n) => {
        const url = (n.parameters as { url?: string }).url ?? "";
        const m = /(\/automation\/[a-z-]+)$/.exec(url);
        return n.type === "n8n-nodes-base.httpRequest" && m?.[1] ? [m[1]] : [];
      });
      expect(signedFor.sort()).toEqual(called.sort());
    });

    it("only reads env vars that are documented or set by compose", () => {
      const known =
        read(".env.automation.example") + read("docker-compose.yml");
      for (const [, name] of text.matchAll(/\$env\.([A-Z0-9_]+)/g))
        expect(known, name).toContain(name);
    });

    it("never reads an HMAC secret from the environment", () => {
      expect(text).not.toMatch(/\$env\.[A-Z0-9_]*SECRET/);
    });

    it("signs and verifies only with credentials the bootstrap creates", () => {
      const bootstrap = read("scripts/n8n-bootstrap.sh");
      for (const n of w.nodes.filter(
        (n) => n.type === "n8n-nodes-base.crypto",
      )) {
        expect(n.parameters, n.name).toMatchObject({
          action: "hmac",
          type: "SHA256",
          encoding: "hex",
        });
        const id = n.credentials?.crypto?.id;
        expect(id, n.name).toBeTruthy();
        expect(bootstrap).toContain(`id: "${String(id)}"`);
      }
    });

    it("sends the Crypto node's HMAC on every call to Convex", () => {
      for (const n of w.nodes.filter(
        (n) => n.type === "n8n-nodes-base.httpRequest",
      )) {
        const from = Object.entries(w.connections).find(([, o]) =>
          o.main?.some((b) => b.some((t) => t?.node === n.name)),
        )?.[0];
        const prev = w.nodes.find((p) => p.name === from);
        expect(prev?.type, n.name).toBe("n8n-nodes-base.crypto");
        expect(JSON.stringify(n.parameters)).toContain(
          '"name":"x-lendloop-signature","value":"=v1={{ $json.hmac }}"',
        );
      }
    });
  });

  it("keeps the HMAC secrets out of n8n's environment", () => {
    for (const file of ["docker-compose.yml", "docker-compose.e2e.yml"]) {
      const compose = read(file);
      expect(compose, file).toMatch(/- LENDLOOP_N8N_WEBHOOK_SECRET=\n/);
      expect(compose, file).toMatch(/- LENDLOOP_CONVEX_AUTOMATION_SECRET=\n/);
    }
  });

  it("serves the webhook path that setup.sh points Convex at", () => {
    const webhook = byFile("loan-event-notifications.json").w.nodes.find(
      (n) => n.type === "n8n-nodes-base.webhook",
    );
    expect(webhook?.parameters.path).toBe("lendloop-loan-events");
    expect(read("scripts/setup.sh")).toContain(
      `/webhook/${String(webhook?.parameters.path)}`,
    );
  });
});

// Runs the real "Prepare check" and "Verify signature" Code nodes with the
// globals n8n provides, and the Crypto node between them as n8n computes it
// (HMAC-SHA256, hex, secret from the credential).
describe("emails n8n can send", () => {
  const code = (file: string, node: string) => {
    const n = byFile(file).w.nodes.find((x) => x.name === node);
    const js = n?.parameters.jsCode;
    if (typeof js !== "string") throw new Error(`no code in ${node}`);
    return js;
  };

  it("accepts and has a template for every loan event Convex sends", () => {
    // A new event Convex knows but n8n doesn't would be refused with 400
    // and never emailed.
    const verify = code("loan-event-notifications.json", "Verify signature");
    const build = code("loan-event-notifications.json", "Build email");
    for (const event of LOAN_EVENTS) {
      expect(verify, event).toContain(`'${event}'`);
      expect(build, event).toContain(`'${event}': {`);
    }
  });

  it("has a template for every reminder type Convex hands out", () => {
    const build = code("daily-reminders.json", "Build email");
    for (const type of REMINDER_TYPES)
      expect(build, type).toContain(`case '${type}':`);
  });
});

describe("n8n webhook signature check", () => {
  const { w } = byFile("loan-event-notifications.json");
  const AsyncFunction = Object.getPrototypeOf(async () => undefined)
    .constructor as new (
    ...args: string[]
  ) => (...args: unknown[]) => Promise<{ json: Record<string, unknown> }[]>;
  const codeOf = (name: string) =>
    new AsyncFunction(
      "$input",
      "require",
      String(w.nodes.find((n) => n.name === name)?.parameters.jsCode),
    );
  const prepare = codeOf("Prepare check");
  const check = codeOf("Verify signature");

  const secret = "webhook-test-secret";
  const payload = {
    version: 1,
    eventId: "notify:loan1:loan.approved",
    event: "loan.approved",
    loanId: "loan1",
    toolName: "Cordless drill",
    startDate: "2026-12-11",
    endDate: "2026-12-12",
    recipient: { name: "Bob", email: "bob@example.com" },
  };

  function sign(body: string, ts: string, key = secret) {
    return (
      "v1=" +
      crypto.createHmac("sha256", key).update(`${ts}.${body}`).digest("hex")
    );
  }

  const require = (m: string) => {
    if (m !== "crypto") throw new Error(`unexpected require(${m})`);
    return crypto;
  };
  const inputOf = (json: Record<string, unknown>) => ({
    first: () => ({ json }),
  });

  async function verify({
    body = JSON.stringify(payload),
    ts = String(Math.floor(Date.now() / 1000)),
    signature,
    credentialSecret = secret,
  }: {
    body?: string;
    ts?: string;
    signature?: string;
    credentialSecret?: string | null; // null: no credential
  } = {}) {
    const headers = {
      "x-lendloop-timestamp": ts,
      "x-lendloop-signature": signature ?? sign(body, ts),
    };
    const context = {
      helpers: {
        getBinaryDataBuffer: async () => Buffer.from(body, "utf8"),
      },
    };
    const [prepared] = await prepare.call(
      context,
      inputOf({ headers }),
      require,
    );
    if (!prepared) throw new Error("Prepare check returned no items");
    // The Crypto node: adds `hmac`, or (no credential) takes its error
    // output with an item that has no `hmac`.
    const hashed =
      credentialSecret === null
        ? { error: "No HMAC secret set in credentials." }
        : {
            ...prepared.json,
            hmac: crypto
              .createHmac("sha256", credentialSecret)
              .update(String(prepared.json.toSign))
              .digest("hex"),
          };
    const [out] = await check.call(context, inputOf(hashed), require);
    if (!out) throw new Error("Verify signature returned no items");
    return out.json;
  }

  it("is wired Webhook -> Prepare check -> Crypto (both outputs) -> Verify signature", () => {
    const next = (name: string) =>
      (w.connections[name]?.main ?? []).map((b) => b.map((t) => t?.node));
    expect(next("Webhook")).toEqual([["Prepare check"]]);
    expect(next("Prepare check")).toEqual([["HMAC of request"]]);
    expect(next("HMAC of request")).toEqual([
      ["Verify signature"],
      ["Verify signature"],
    ]);
    const hmac = w.nodes.find((n) => n.name === "HMAC of request");
    expect(hmac?.type).toBe("n8n-nodes-base.crypto");
    expect(hmac).toMatchObject({ onError: "continueErrorOutput" });
  });

  it("accepts a correctly signed payload", async () => {
    expect(await verify()).toEqual({ valid: true, payload });
  });

  it("fails closed without a credential", async () => {
    expect(await verify({ credentialSecret: null })).toMatchObject({
      valid: false,
      status: 401,
      reason: "missing_secret",
    });
  });

  it("rejects a signature made with another secret", async () => {
    const ts = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify(payload);
    expect(
      await verify({ ts, body, signature: sign(body, ts, "wrong") }),
    ).toMatchObject({ valid: false, reason: "signature_mismatch" });
  });

  it("rejects a body that was changed after signing", async () => {
    const ts = String(Math.floor(Date.now() / 1000));
    const signature = sign(JSON.stringify(payload), ts);
    const tampered = JSON.stringify({
      ...payload,
      recipient: { name: "Eve", email: "eve@example.com" },
    });
    expect(await verify({ ts, body: tampered, signature })).toMatchObject({
      valid: false,
      reason: "signature_mismatch",
    });
  });

  it("rejects re-serialised JSON (must verify the raw bytes)", async () => {
    const ts = String(Math.floor(Date.now() / 1000));
    const signature = sign(JSON.stringify(payload), ts);
    const reformatted = JSON.stringify(payload, null, 2);
    expect(await verify({ ts, body: reformatted, signature })).toMatchObject({
      valid: false,
      reason: "signature_mismatch",
    });
  });

  it("rejects a stale timestamp (replay)", async () => {
    const ts = String(Math.floor(Date.now() / 1000) - 301);
    expect(await verify({ ts })).toMatchObject({
      valid: false,
      reason: "stale_timestamp",
    });
  });

  it("rejects a malformed signature header", async () => {
    expect(await verify({ signature: "sha256=abc" })).toMatchObject({
      valid: false,
      reason: "bad_signature_format",
    });
  });

  it("answers 400 for a signed but invalid payload", async () => {
    const body = JSON.stringify({ ...payload, event: "loan.unknown" });
    expect(await verify({ body })).toMatchObject({
      valid: false,
      status: 400,
      reason: "invalid_payload",
    });
  });

  it("drops the unverified payload on rejection", async () => {
    const out = await verify({ signature: "v1=" + "0".repeat(64) });
    expect(out).not.toHaveProperty("payload");
  });
});
