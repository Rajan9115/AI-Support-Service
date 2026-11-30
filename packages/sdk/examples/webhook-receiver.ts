import { InMemoryWebhookReplayStore } from "@resolveai/sdk";
import { verifyWebhookSignatureSync } from "@resolveai/sdk/node";

const replayStore = new InMemoryWebhookReplayStore();

export function handleWebhookRequest(params: {
  rawBody: string;
  signatureHeader: string;
  deliveryId: string;
  secret: string;
}) {
  const result = verifyWebhookSignatureSync({
    rawBody: params.rawBody,
    signatureHeader: params.signatureHeader,
    deliveryId: params.deliveryId,
    secret: params.secret,
    toleranceSeconds: 300,
    replayStore,
  });

  if (!result.valid) {
    return { status: 401, reason: result.reason };
  }

  const event = JSON.parse(params.rawBody) as { id: string; type: string; data: unknown };
  return { status: 200, processedEventId: event.id, type: event.type };
}
