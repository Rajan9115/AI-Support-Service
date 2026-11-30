import { createHmac, timingSafeEqual } from "node:crypto";
import {
  finalizeWebhookVerification,
  precheckWebhookVerification,
  type WebhookVerificationInput,
  type WebhookVerificationResult,
} from "./webhooks.js";

export function verifyWebhookSignatureSync(
  input: WebhookVerificationInput,
): WebhookVerificationResult {
  const precheck = precheckWebhookVerification(input);
  if (!precheck.ok) {
    return precheck.result;
  }

  const expectedHex = createHmac("sha256", input.secret)
    .update(`${precheck.timestamp}.${input.rawBody}`)
    .digest("hex");
  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const providedBuf = Buffer.from(precheck.signatureHex, "utf8");
  const matches =
    expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf);

  return finalizeWebhookVerification({ input, precheck, matches });
}
