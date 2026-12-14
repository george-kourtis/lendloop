import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  MAX_CLOCK_SKEW_SECONDS,
  sign,
  signedHeaders,
  verify,
} from "../convex/lib/hmac";

const secret = "test-secret";
const body = '{"loanId":"abc","status":"sent"}';
const now = 1_765_000_000_000; // fixed clock
const ts = String(Math.floor(now / 1000));

async function check(overrides: Partial<Parameters<typeof verify>[0]> = {}) {
  return verify({
    secret,
    timestamp: ts,
    signature: await sign(secret, ts, body),
    rawBody: body,
    nowMs: now,
    ...overrides,
  });
}

describe("HMAC signing", () => {
  it("matches Node's crypto (the algorithm n8n Code nodes use)", async () => {
    const expected = createHmac("sha256", secret)
      .update(`${ts}.${body}`)
      .digest("hex");
    expect(await sign(secret, ts, body)).toBe(`v1=${expected}`);
  });

  it("signedHeaders produces headers that verify", async () => {
    const headers = await signedHeaders(secret, body, now);
    const result = await verify({
      secret,
      timestamp: headers["x-lendloop-timestamp"] ?? null,
      signature: headers["x-lendloop-signature"] ?? null,
      rawBody: body,
      nowMs: now,
    });
    expect(result).toEqual({ ok: true });
  });

  it("binds a signature to the endpoint it was made for", async () => {
    const target = "POST /automation/admin-digest";
    const expected = createHmac("sha256", secret)
      .update(`${ts}.${target}.${body}`)
      .digest("hex");
    const signature = await sign(secret, ts, body, target);
    expect(signature).toBe(`v1=${expected}`);

    expect(await check({ signature, target })).toEqual({ ok: true });
    // The same bytes sent to another endpoint, or checked without one.
    for (const other of ["POST /automation/due-reminders", undefined]) {
      expect(await check({ signature, target: other })).toEqual({
        ok: false,
        reason: "signature_mismatch",
      });
    }
  });
});

describe("HMAC verification", () => {
  it("accepts a valid signature", async () => {
    expect(await check()).toEqual({ ok: true });
  });

  it("rejects a tampered body", async () => {
    expect(await check({ rawBody: body.replace("sent", "failed") })).toEqual({
      ok: false,
      reason: "signature_mismatch",
    });
  });

  it("rejects re-serialised JSON (must verify the raw bytes)", async () => {
    const reserialised = JSON.stringify(JSON.parse(body), null, 1);
    expect((await check({ rawBody: reserialised })).ok).toBe(false);
  });

  it("rejects the wrong secret", async () => {
    expect(await check({ secret: "other-secret" })).toEqual({
      ok: false,
      reason: "signature_mismatch",
    });
  });

  it("rejects a changed timestamp (it is part of the signed string)", async () => {
    const signature = await sign(secret, ts, body);
    const later = String(Number(ts) + 1);
    expect(await check({ timestamp: later, signature })).toEqual({
      ok: false,
      reason: "signature_mismatch",
    });
  });

  it("rejects replays older than the allowed clock skew", async () => {
    const old = String(Number(ts) - MAX_CLOCK_SKEW_SECONDS - 1);
    const signature = await sign(secret, old, body);
    expect(await check({ timestamp: old, signature })).toEqual({
      ok: false,
      reason: "stale_timestamp",
    });
  });

  it("rejects timestamps too far in the future", async () => {
    const future = String(Number(ts) + MAX_CLOCK_SKEW_SECONDS + 1);
    const signature = await sign(secret, future, body);
    expect((await check({ timestamp: future, signature })).ok).toBe(false);
  });

  it.each([
    [{ timestamp: null }, "missing_headers"],
    [{ signature: null }, "missing_headers"],
    [{ timestamp: "12abc" }, "bad_timestamp"],
    [{ signature: "sha256=deadbeef" }, "bad_signature_format"],
    [{ signature: `v1=${"A".repeat(64)}` }, "bad_signature_format"],
  ] as const)("rejects malformed input %o", async (overrides, reason) => {
    expect(await check(overrides)).toEqual({ ok: false, reason });
  });

  it("fails closed when no secret is configured", async () => {
    expect(await check({ secret: undefined })).toEqual({
      ok: false,
      reason: "missing_secret",
    });
    expect(await check({ secret: "" })).toEqual({
      ok: false,
      reason: "missing_secret",
    });
  });
});
