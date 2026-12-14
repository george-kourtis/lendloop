/**
 * HMAC-SHA256 request signing shared by both directions:
 *   Convex -> n8n  (secret: LENDLOOP_N8N_WEBHOOK_SECRET)
 *   n8n -> Convex  (secret: LENDLOOP_CONVEX_AUTOMATION_SECRET)
 *
 *   X-LendLoop-Timestamp: <unix seconds>
 *   X-LendLoop-Signature: v1=<hex(HMAC_SHA256(secret, signedString))>
 *
 *   n8n -> Convex:  signedString = `${timestamp}.${method} ${path}.${rawBody}`
 *   Convex -> n8n:  signedString = `${timestamp}.${rawBody}`
 *
 * The timestamp is inside the signed string, so it can't be changed without
 * breaking the signature, and old requests are rejected as replays.
 * n8n -> Convex also signs the endpoint ("POST /automation/reminders"): all
 * four Convex endpoints share one secret, and some accept the same body, so
 * without it a captured request could be replayed to a different endpoint.
 * Convex -> n8n goes to a single webhook with its own secret, so the body is
 * enough (and n8n doesn't depend on the path a proxy might rewrite).
 * The receiver must verify the exact raw bytes it received, never re-serialised
 * JSON (key order and whitespace would differ).
 *
 * Uses Web Crypto only, so it runs in the Convex runtime, Node and tests.
 */

export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const SIGNATURE_HEADER = "x-lendloop-signature";
export const MAX_CLOCK_SKEW_SECONDS = 300;

const encoder = new TextEncoder();

function importKey(secret: string, usage: "sign" | "verify") {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * The string the signature covers. `target` ("POST /automation/reminders")
 * binds it to one endpoint; requests to n8n leave it out (see above).
 */
export function signedString(
  timestamp: string,
  rawBody: string,
  target?: string,
): string {
  return target === undefined
    ? `${timestamp}.${rawBody}`
    : `${timestamp}.${target}.${rawBody}`;
}

export async function sign(
  secret: string,
  timestamp: string,
  rawBody: string,
  target?: string,
): Promise<string> {
  const key = await importKey(secret, "sign");
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(signedString(timestamp, rawBody, target)),
  );
  return `v1=${toHex(mac)}`;
}

/** Headers to attach to an outgoing signed request. */
export async function signedHeaders(
  secret: string,
  rawBody: string,
  nowMs: number = Date.now(),
  target?: string,
): Promise<Record<string, string>> {
  const timestamp = Math.floor(nowMs / 1000).toString();
  return {
    [TIMESTAMP_HEADER]: timestamp,
    [SIGNATURE_HEADER]: await sign(secret, timestamp, rawBody, target),
  };
}

export type VerifyResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "missing_secret"
        | "missing_headers"
        | "bad_timestamp"
        | "stale_timestamp"
        | "bad_signature_format"
        | "signature_mismatch";
    };

export async function verify(input: {
  secret: string | undefined;
  timestamp: string | null;
  signature: string | null;
  rawBody: string;
  /** The endpoint the request was sent to, when it is signed (see above). */
  target?: string;
  nowMs?: number;
}): Promise<VerifyResult> {
  const { secret, timestamp, signature, rawBody, target } = input;
  // Fail closed: an unconfigured secret must never mean "accept everything".
  if (!secret) return { ok: false, reason: "missing_secret" };
  if (!timestamp || !signature) return { ok: false, reason: "missing_headers" };
  if (!/^\d{1,12}$/.test(timestamp))
    return { ok: false, reason: "bad_timestamp" };

  const nowSeconds = Math.floor((input.nowMs ?? Date.now()) / 1000);
  if (Math.abs(nowSeconds - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) {
    return { ok: false, reason: "stale_timestamp" };
  }

  const hex = /^v1=([0-9a-f]{64})$/.exec(signature)?.[1];
  if (hex === undefined) return { ok: false, reason: "bad_signature_format" };

  // crypto.subtle.verify compares MACs in constant time, so response timing
  // does not reveal how many leading bytes of a forged signature were right.
  const key = await importKey(secret, "verify");
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    fromHex(hex),
    encoder.encode(signedString(timestamp, rawBody, target)),
  );
  return valid ? { ok: true } : { ok: false, reason: "signature_mismatch" };
}
