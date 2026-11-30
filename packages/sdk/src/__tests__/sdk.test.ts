import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  InMemoryWebhookReplayStore,
  ResolveAIAuthenticationError,
  ResolveAIClient,
  ResolveAITimeoutError,
  ResolveAIValidationError,
  verifyWebhookSignature,
} from "../index.js";
import { verifyWebhookSignatureSync } from "../node.js";

describe("@resolveai/sdk", () => {
  it("exchanges publicId for session token, retries transient errors with idempotency key, and streams SSE", async () => {
    const seenKeys: string[] = [];
    let chatAttempts = 0;

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/runtime/sessions")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              token: "rt_test_123",
              expiresInSeconds: 3600,
              project: { id: "p1", name: "Demo", publicId: "proj_pub_1234" },
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url.endsWith("/v1/runtime/chat")) {
        const body = JSON.parse(String(init?.body)) as { idempotencyKey: string };
        seenKeys.push(body.idempotencyKey);
        chatAttempts += 1;
        if (chatAttempts === 1) {
          return new Response(
            JSON.stringify({
              success: false,
              error: { code: "DEPENDENCY_UNAVAILABLE", message: "Temporary outage" },
            }),
            { status: 503, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              conversation: {
                id: "conv_1",
                organizationId: "org_1",
                projectId: "p1",
                channel: "sdk",
                status: "ai_active",
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              userMessage: {
                id: "m1",
                conversationId: "conv_1",
                senderType: "customer",
                content: "Hi",
                createdAt: new Date().toISOString(),
              },
              assistantMessage: {
                id: "m2",
                conversationId: "conv_1",
                senderType: "ai",
                content: "Hello!",
                createdAt: new Date().toISOString(),
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url.endsWith("/v1/runtime/chat/stream")) {
        const encoder = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('event: meta\ndata: {"conversationId":"c_s"}\n\n'));
            controller.enqueue(encoder.encode('event: delta\ndata: {"textDelta":"Hel"}\n\n'));
            controller.enqueue(encoder.encode('event: delta\ndata: {"textDelta":"lo!"}\n\n'));
            controller.enqueue(
              encoder.encode(
                'event: done\ndata: {"conversation":{"id":"c_s"},"userMessage":{"id":"u1"},"assistantMessage":{"id":"a1"}}\n\n',
              ),
            );
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        });
      }

      return new Response("Not Found", { status: 404 });
    };

    const client = new ResolveAIClient({
      baseUrl: "https://api.resolveai.example",
      fetchImpl: fakeFetch,
      retry: { maxRetries: 2, baseDelayMs: 1, maxDelayMs: 5 },
    });

    const ses = await client.createSession({ publicId: "proj_pub_1234", endUserId: "user_9" });
    expect(ses.token).toBe("rt_test_123");
    expect(client.getRuntimeToken()).toBe("rt_test_123");

    const msg = await client.sendMessage({ message: "Hi" });
    expect(msg.assistantMessage.content).toBe("Hello!");
    expect(chatAttempts).toBe(2);
    expect(seenKeys).toHaveLength(2);
    expect(seenKeys[0]).toBe(seenKeys[1]);

    const events: string[] = [];
    for await (const ev of client.streamMessage({ message: "Stream?" })) {
      events.push(ev.type === "delta" ? `delta:${ev.textDelta}` : ev.type);
    }
    expect(events).toEqual(["meta", "delta:Hel", "delta:lo!", "done"]);
  });

  it("maps 400/401/408 errors to typed classes without retrying non-retryable client failures", async () => {
    let authAttempts = 0;
    const clientNoRetry = new ResolveAIClient({
      baseUrl: "https://api.resolveai.example",
      retry: { maxRetries: 2, baseDelayMs: 1, maxDelayMs: 5 },
      fetchImpl: async () => {
        authAttempts += 1;
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: "UNAUTHENTICATED", message: "Bad token", requestId: "req_1" },
          }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        );
      },
    });

    await expect(clientNoRetry.sendMessage({ message: "Hi" })).rejects.toBeInstanceOf(
      ResolveAIAuthenticationError,
    );
    expect(authAttempts).toBe(1);

    const validationClient = new ResolveAIClient({
      baseUrl: "https://api.resolveai.example",
      retry: { maxRetries: 0 },
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            success: false,
            error: { code: "VALIDATION_ERROR", message: "Invalid input" },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    });
    await expect(validationClient.sendMessage({ message: "" })).rejects.toBeInstanceOf(
      ResolveAIValidationError,
    );

    const timeoutClient = new ResolveAIClient({
      baseUrl: "https://api.resolveai.example",
      timeoutMs: 15,
      retry: { maxRetries: 0 },
      fetchImpl: async (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
    });
    await expect(timeoutClient.sendMessage({ message: "slow" })).rejects.toBeInstanceOf(
      ResolveAITimeoutError,
    );
  });

  it("verifies webhook HMAC signatures, enforces timestamp tolerance, and blocks replays", async () => {
    const secret = "whsec_test_signing_key";
    const rawBody = JSON.stringify({ id: "evt_1", type: "ticket.created" });
    const timestamp = 1_700_000_000;
    const mac = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
    const header = `t=${timestamp},v1=${mac}`;
    const replayStore = new InMemoryWebhookReplayStore();

    const first = await verifyWebhookSignature({
      rawBody,
      signatureHeader: header,
      secret,
      deliveryId: "del_1",
      nowSeconds: timestamp + 10,
      replayStore,
    });
    expect(first.valid).toBe(true);

    // Same deliveryId rejected as replay
    const replayed = verifyWebhookSignatureSync({
      rawBody,
      signatureHeader: header,
      secret,
      deliveryId: "del_1",
      nowSeconds: timestamp + 20,
      replayStore,
    });
    expect(replayed.valid).toBe(false);
    expect(replayed.reason).toBe("replayed_delivery");

    // Expired timestamp rejected
    const expired = verifyWebhookSignatureSync({
      rawBody,
      signatureHeader: header,
      secret,
      nowSeconds: timestamp + 1000,
    });
    expect(expired.valid).toBe(false);
    expect(expired.reason).toBe("timestamp_outside_tolerance");
  });
});
