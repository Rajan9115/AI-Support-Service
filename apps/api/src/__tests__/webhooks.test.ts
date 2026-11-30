import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createV1Modules } from "../container.js";
import { createLogger } from "../infrastructure/logger/logger.js";
import { verifyWebhookSignatureHeader } from "../security/crypto.js";
import { createInMemoryRepositories } from "./in-memory-repositories.js";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";

function buildWebhookTestHarness(options?: {
  fetchImpl?: typeof fetch;
  dnsLookup?: (hostname: string) => Promise<Array<{ address: string }>>;
  maxDeliveryAttempts?: number;
}) {
  const repositories = createInMemoryRepositories();
  const capturedRequests: Array<{
    url: string;
    headers: Record<string, string>;
    body: string;
  }> = [];

  const defaultFetch: typeof fetch = async (input, init) => {
    const rawHeaders: Record<string, string> = {};
    const h = init?.headers;
    if (h && typeof h === "object" && !Array.isArray(h)) {
      for (const [k, v] of Object.entries(h)) {
        rawHeaders[k.toLowerCase()] = String(v);
      }
    }
    capturedRequests.push({
      url: String(input),
      headers: rawHeaders,
      body: typeof init?.body === "string" ? init.body : "",
    });
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const dnsLookup = options?.dnsLookup ?? (async () => [{ address: "93.184.216.34" }]);

  const v1 = createV1Modules({
    repositories,
    sessionSecret: TEST_SECRET,
    isProduction: false,
    logger: createLogger("silent"),
    webhookFetch: options?.fetchImpl ?? defaultFetch,
    webhookDnsLookup: dnsLookup,
    webhookMaxDeliveryAttempts: options?.maxDeliveryAttempts ?? 3,
  });

  const app = createApp({
    logger: createLogger("silent"),
    allowedOrigins: ["http://localhost:3000"],
    readinessChecks: { checkMongo: async () => true, checkRedis: async () => true },
    v1Routers: {
      auth: v1.authRouter,
      organizations: v1.organizationRouter,
      projects: v1.projectRouter,
      runtime: v1.runtimeRouter,
      conversations: v1.conversationsRouter,
      tickets: v1.ticketsRouter,
    },
  });

  return { app, v1, repositories, capturedRequests };
}

describe("Phase 10: Webhooks, HMAC Signatures, Retries, Replay, and Isolation", () => {
  it("creates webhooks with SSRF protection, hides secrets on list, delivers signed events, and supports rotation", async () => {
    const { app, capturedRequests } = buildWebhookTestHarness();
    const owner = request.agent(app);

    await owner.post("/v1/auth/register").send({
      email: "owner@hooks.com",
      password: "Password123!",
      name: "Hooks Owner",
      organizationName: "Hooks Org",
    });

    const projRes = await owner.post("/v1/projects").send({ name: "Hooks App", slug: "hooks-app" });
    const projectId = projRes.body.data.id as string;
    const publicId = projRes.body.data.publicId as string;

    // SSRF target rejected
    const badWebhook = await owner
      .post(`/v1/projects/${projectId}/webhooks`)
      .send({ url: "http://127.0.0.1:8080/hook", events: ["message.created"] });
    expect(badWebhook.status).toBe(403);

    // Valid webhook returns signing secret once
    const created = await owner.post(`/v1/projects/${projectId}/webhooks`).send({
      url: "https://hooks.customer.example/events",
      description: "CRM webhook",
      events: ["conversation.started", "message.created", "webhook.test"],
    });
    expect(created.status).toBe(201);
    const webhookId = created.body.data.webhook.id as string;
    const initialSecret = created.body.data.secret as string;
    expect(initialSecret).toMatch(/^whsec_/);

    // Subsequent GET hides secret & encryptedSecret
    const listRes = await owner.get(`/v1/projects/${projectId}/webhooks`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data[0].secret).toBeUndefined();
    expect(listRes.body.data[0].encryptedSecret).toBeUndefined();
    expect(listRes.body.data[0].secretPrefix).toBe(initialSecret.slice(0, 12));

    // Triggering runtime chat dispatches conversation.started & message.created
    const sesRes = await request(app).post("/v1/runtime/sessions").send({ publicId });
    const chatRes = await request(app)
      .post("/v1/runtime/chat")
      .set("Authorization", `Bearer ${sesRes.body.data.token}`)
      .send({ message: "Need help with order" });
    expect(chatRes.status).toBe(200);

    expect(capturedRequests.length).toBeGreaterThanOrEqual(2);
    const firstReq = capturedRequests[0]!;
    const sig = firstReq.headers["x-resolveai-signature"]!;
    const timestamp = Number.parseInt(firstReq.headers["x-resolveai-timestamp"]!, 10);
    expect(firstReq.headers["x-resolveai-event-id"]).toBeTruthy();
    expect(firstReq.headers["x-resolveai-delivery-id"]).toBeTruthy();

    // Valid signature passes verification; tampered payload fails; stale timestamp fails
    expect(
      verifyWebhookSignatureHeader({
        secret: initialSecret,
        signatureHeader: sig,
        rawBody: firstReq.body,
        nowSeconds: timestamp,
      }),
    ).toBe(true);
    expect(
      verifyWebhookSignatureHeader({
        secret: initialSecret,
        signatureHeader: sig,
        rawBody: `${firstReq.body} `,
        nowSeconds: timestamp,
      }),
    ).toBe(false);
    expect(
      verifyWebhookSignatureHeader({
        secret: initialSecret,
        signatureHeader: sig,
        rawBody: firstReq.body,
        nowSeconds: timestamp + 601,
      }),
    ).toBe(false);

    // Secret rotation issues new secret
    const rotated = await owner.post(
      `/v1/projects/${projectId}/webhooks/${webhookId}/rotate-secret`,
    );
    expect(rotated.status).toBe(200);
    const nextSecret = rotated.body.data.secret as string;
    expect(nextSecret).not.toBe(initialSecret);

    const testTrigger = await owner.post(`/v1/projects/${projectId}/webhooks/${webhookId}/test`);
    expect(testTrigger.status).toBe(201);
    expect(testTrigger.body.data.status).toBe("delivered");

    const lastReq = capturedRequests[capturedRequests.length - 1]!;
    expect(
      verifyWebhookSignatureHeader({
        secret: nextSecret,
        signatureHeader: lastReq.headers["x-resolveai-signature"]!,
        rawBody: lastReq.body,
        nowSeconds: Number.parseInt(lastReq.headers["x-resolveai-timestamp"]!, 10),
      }),
    ).toBe(true);
  });

  it("records transient failure retries, replay recovery, idempotent dispatch, and dead-letter exhaustion", async () => {
    let attempts = 0;
    const { app, v1, repositories } = buildWebhookTestHarness({
      maxDeliveryAttempts: 2,
      fetchImpl: async () => {
        attempts += 1;
        if (attempts === 1) {
          return new Response("upstream error", { status: 503 });
        }
        if (attempts === 2) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response("bad gateway", { status: 502 });
      },
    });

    const owner = request.agent(app);
    const reg = await owner.post("/v1/auth/register").send({
      email: "retry@hooks.com",
      password: "Password123!",
      name: "Retry Owner",
      organizationName: "Retry Org",
    });
    const orgId = reg.body.data.organization.id as string;
    const projRes = await owner.post("/v1/projects").send({ name: "Retry App", slug: "retry-app" });
    const projectId = projRes.body.data.id as string;

    const created = await owner.post(`/v1/projects/${projectId}/webhooks`).send({
      url: "https://hooks.customer.example/retry",
      events: ["webhook.test", "ticket.created"],
    });
    const webhookId = created.body.data.webhook.id as string;

    // First attempt returns 503 -> marked failed
    const testRes = await owner.post(`/v1/projects/${projectId}/webhooks/${webhookId}/test`);
    expect(testRes.status).toBe(201);
    expect(testRes.body.data.status).toBe("failed");
    expect(testRes.body.data.attemptCount).toBe(1);
    const deliveryId = testRes.body.data.id as string;

    // Replay recovers to delivered
    const replayRes = await owner.post(
      `/v1/projects/${projectId}/webhooks/${webhookId}/deliveries/${deliveryId}/replay`,
    );
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.status).toBe("delivered");
    expect(replayRes.body.data.attemptCount).toBe(2);

    // Duplicate eventId dispatch is idempotent (creates single delivery record)
    const d1 = await v1.webhookService.dispatchEvent({
      organizationId: orgId,
      projectId,
      eventType: "ticket.created",
      eventId: "evt_idem_ticket_1",
      data: {
        ticketId: "t_1",
        conversationId: "c_1",
        title: "Need help",
        priority: "medium",
        status: "open",
      },
      requestId: "req-1",
    });
    const d2 = await v1.webhookService.dispatchEvent({
      organizationId: orgId,
      projectId,
      eventType: "ticket.created",
      eventId: "evt_idem_ticket_1",
      data: {
        ticketId: "t_1",
        conversationId: "c_1",
        title: "Need help",
        priority: "medium",
        status: "open",
      },
      requestId: "req-2",
    });
    expect(d1[0]!.id).toBe(d2[0]!.id);
    expect(d1[0]!.status).toBe("failed");

    // Exhausting second attempt transitions to dead_letter
    const exhausted = await v1.webhookService.processDeliveryJob({
      organizationId: orgId,
      deliveryId: d1[0]!.id,
      requestId: "req-3",
    });
    expect(exhausted?.status).toBe("dead_letter");
    expect(exhausted?.attemptCount).toBe(2);

    const list = await repositories.webhookDeliveries.listByWebhookInProject(
      orgId,
      projectId,
      webhookId,
    );
    expect(list).toHaveLength(2);
  });

  it("blocks cross-organization access to webhook endpoints and deliveries", async () => {
    const { app } = buildWebhookTestHarness();
    const orgA = request.agent(app);
    const orgB = request.agent(app);

    await orgA.post("/v1/auth/register").send({
      email: "a@hooks.com",
      password: "Password123!",
      name: "Org A",
      organizationName: "Hooks Org A",
    });
    await orgB.post("/v1/auth/register").send({
      email: "b@hooks.com",
      password: "Password123!",
      name: "Org B",
      organizationName: "Hooks Org B",
    });

    const projA = await orgA.post("/v1/projects").send({ name: "Proj A", slug: "proj-a" });
    const projAId = projA.body.data.id as string;

    const hookA = await orgA.post(`/v1/projects/${projAId}/webhooks`).send({
      url: "https://hooks.customer.example/org-a",
      events: ["webhook.test"],
    });
    const hookAId = hookA.body.data.webhook.id as string;

    expect((await orgB.get(`/v1/projects/${projAId}/webhooks`)).status).toBe(404);
    expect((await orgB.get(`/v1/projects/${projAId}/webhooks/${hookAId}/deliveries`)).status).toBe(
      404,
    );
    expect((await orgB.delete(`/v1/projects/${projAId}/webhooks/${hookAId}`)).status).toBe(404);
  });
});
