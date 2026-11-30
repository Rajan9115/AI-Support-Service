# @resolveai/sdk

Typed JavaScript/TypeScript SDK for integrating ResolveAI into browser apps, Node.js services, and webhook consumers.

## Runtime Session & Chat Usage

```ts
import { ResolveAIClient, ResolveAIError } from "@resolveai/sdk";

const client = new ResolveAIClient({
  baseUrl: "https://api.yourdomain.com",
  timeoutMs: 15_000,
  retry: { maxRetries: 2, baseDelayMs: 200, maxDelayMs: 5_000 },
});

await client.createSession({
  publicId: "proj_pub_your_project_id",
  endUserId: "customer_123",
});

const response = await client.sendMessage({
  message: "How do I update my billing email?",
});

console.log(response.assistantMessage.content);
```

## Streaming Responses (SSE)

```ts
for await (const event of client.streamMessage({
  conversationId: response.conversation.id,
  message: "Can you share the billing link?",
})) {
  if (event.type === "delta") {
    process.stdout.write(event.textDelta);
  }
}
```

## Webhook Signature Verification & Replay Protection

```ts
import { InMemoryWebhookReplayStore } from "@resolveai/sdk";
import { verifyWebhookSignatureSync } from "@resolveai/sdk/node";

const replayStore = new InMemoryWebhookReplayStore();

const check = verifyWebhookSignatureSync({
  rawBody,
  signatureHeader: req.header("x-resolveai-signature") ?? "",
  deliveryId: req.header("x-resolveai-delivery-id") ?? "",
  secret: process.env.RESOLVEAI_WEBHOOK_SECRET!,
  replayStore,
});

if (!check.valid) {
  throw new Error(`Invalid webhook signature: ${check.reason}`);
}
```
