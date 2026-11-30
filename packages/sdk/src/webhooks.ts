export interface WebhookVerificationInput {
  rawBody: string;
  signatureHeader: string;
  secret: string;
  deliveryId?: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
  replayStore?: WebhookReplayStore;
}

export interface WebhookVerificationResult {
  valid: boolean;
  reason?: string;
  timestamp?: number;
  deliveryId?: string;
}

export interface WebhookReplayStore {
  hasSeen(key: string, nowSeconds?: number): boolean;
  markSeen(key: string, ttlSeconds: number, nowSeconds?: number): void;
}

export class InMemoryWebhookReplayStore implements WebhookReplayStore {
  private readonly seen = new Map<string, number>();

  hasSeen(key: string, nowSeconds: number = Math.floor(Date.now() / 1000)): boolean {
    const expiresAt = this.seen.get(key);
    if (expiresAt === undefined) {
      return false;
    }
    if (expiresAt <= nowSeconds) {
      this.seen.delete(key);
      return false;
    }
    return true;
  }

  markSeen(
    key: string,
    ttlSeconds: number,
    nowSeconds: number = Math.floor(Date.now() / 1000),
  ): void {
    this.seen.set(key, nowSeconds + ttlSeconds);
  }
}

export function parseSignatureHeader(
  header: string,
): { timestamp: number; signatureHex: string } | null {
  const parts = header.split(",").map((part) => part.trim());
  const timestampSegment = parts.find((part) => part.startsWith("t="));
  const v1Segment = parts.find((part) => part.startsWith("v1="));
  if (!timestampSegment || !v1Segment) {
    return null;
  }

  const timestamp = Number.parseInt(timestampSegment.slice(2), 10);
  const signatureHex = v1Segment.slice(3).toLowerCase();
  if (!Number.isFinite(timestamp) || !/^[a-f0-9]+$/.test(signatureHex)) {
    return null;
  }

  return { timestamp, signatureHex };
}

export function constantTimeEqualStrings(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

export type SignaturePrecheckOutcome =
  | {
      ok: true;
      timestamp: number;
      signatureHex: string;
      now: number;
      tolerance: number;
    }
  | { ok: false; result: WebhookVerificationResult };

export function precheckWebhookVerification(
  input: WebhookVerificationInput,
): SignaturePrecheckOutcome {
  const parsed = parseSignatureHeader(input.signatureHeader);
  if (!parsed) {
    return { ok: false, result: { valid: false, reason: "malformed_signature_header" } };
  }

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = input.toleranceSeconds ?? 300;
  if (Math.abs(now - parsed.timestamp) > tolerance) {
    return {
      ok: false,
      result: {
        valid: false,
        reason: "timestamp_outside_tolerance",
        timestamp: parsed.timestamp,
      },
    };
  }

  if (input.deliveryId && input.replayStore?.hasSeen(input.deliveryId, now)) {
    return {
      ok: false,
      result: {
        valid: false,
        reason: "replayed_delivery",
        timestamp: parsed.timestamp,
        deliveryId: input.deliveryId,
      },
    };
  }

  return {
    ok: true,
    timestamp: parsed.timestamp,
    signatureHex: parsed.signatureHex,
    now,
    tolerance,
  };
}

export function finalizeWebhookVerification(params: {
  input: WebhookVerificationInput;
  precheck: Extract<SignaturePrecheckOutcome, { ok: true }>;
  matches: boolean;
}): WebhookVerificationResult {
  if (!params.matches) {
    return {
      valid: false,
      reason: "signature_mismatch",
      timestamp: params.precheck.timestamp,
    };
  }

  if (params.input.deliveryId && params.input.replayStore) {
    params.input.replayStore.markSeen(
      params.input.deliveryId,
      params.precheck.tolerance * 2,
      params.precheck.now,
    );
  }

  return {
    valid: true,
    timestamp: params.precheck.timestamp,
    deliveryId: params.input.deliveryId,
  };
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyWebhookSignature(
  input: WebhookVerificationInput,
): Promise<WebhookVerificationResult> {
  const precheck = precheckWebhookVerification(input);
  if (!precheck.ok) {
    return precheck.result;
  }

  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(input.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const macBuffer = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${precheck.timestamp}.${input.rawBody}`),
  );
  const expectedHex = bytesToHex(new Uint8Array(macBuffer));

  return finalizeWebhookVerification({
    input,
    precheck,
    matches: constantTimeEqualStrings(expectedHex, precheck.signatureHex),
  });
}
