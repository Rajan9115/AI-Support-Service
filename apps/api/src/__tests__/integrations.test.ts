import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createV1Modules } from "../container.js";
import { createLogger } from "../infrastructure/logger/logger.js";
import { createInMemoryRepositories } from "./in-memory-repositories.js";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";

function buildIntegrationsTestHarness(options?: { fetchImpl?: typeof fetch }) {
  const repositories = createInMemoryRepositories();
  const capturedCalls: Array<{
    url: string;
    method: string;
    headers: Record<string, string>;
    body?: string;
  }> = [];

  const defaultFetch: typeof fetch = async (input, init) => {
    const rawHeaders: Record<string, string> = {};
    const h = init?.headers;
    if (h && typeof h === "object" && !Array.isArray(h)) {
      for (const [k, v] of Object.entries(h)) {
        rawHeaders[k.toLowerCase()] = String(v);
      }
    }
    capturedCalls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: rawHeaders,
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    return new Response(JSON.stringify({ orderId: "ord_123", status: "shipped" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const v1 = createV1Modules({
    repositories,
    sessionSecret: TEST_SECRET,
    isProduction: false,
    logger: createLogger("silent"),
    integrationFetch: options?.fetchImpl ?? defaultFetch,
    integrationDnsLookup: async () => [{ address: "93.184.216.34" }],
  });

  const app = createApp({
    logger: createLogger("silent"),
    allowedOrigins: ["http://localhost:3000"],
    isRuntimeOriginAllowed: (origin) =>
      repositories.projects.isOriginAllowed?.(origin) ?? Promise.resolve(false),
    readinessChecks: { checkMongo: async () => true, checkRedis: async () => true },
    v1Routers: {
      auth: v1.authRouter,
      organizations: v1.organizationRouter,
      projects: v1.projectRouter,
      runtime: v1.runtimeRouter,
    },
  });

  return { app, v1, repositories, capturedCalls };
}

describe("Phase 10: External Integrations Security, Allowlists, Limits, CORS, and Isolation", () => {
  it("encrypts integration secrets, enforces destination allowlists, SSRF rules, and approval gates", async () => {
    const { app, v1, repositories, capturedCalls } = buildIntegrationsTestHarness();
    const owner = request.agent(app);

    const reg = await owner.post("/v1/auth/register").send({
      email: "owner@int.com",
      password: "Password123!",
      name: "Int Owner",
      organizationName: "Int Org",
    });
    const orgId = reg.body.data.organization.id as string;

    const projRes = await owner
      .post("/v1/projects")
      .send({ name: "Orders App", slug: "orders-app" });
    const projectId = projRes.body.data.id as string;

    // SSRF baseUrl rejected
    const badSsrf = await owner.post(`/v1/projects/${projectId}/integrations`).send({
      name: "local_api",
      description: "Disallowed private base URL",
      baseUrl: "http://169.254.169.254",
      allowedPaths: ["/latest"],
    });
    expect(badSsrf.status).toBe(403);

    // Create external integration with encrypted bearer secret and approval requirement
    const created = await owner.post(`/v1/projects/${projectId}/integrations`).send({
      name: "orders_api",
      description: "Lookup customer order statuses",
      baseUrl: "https://api.merchant.example",
      allowedPaths: ["/orders"],
      method: "POST",
      timeoutMs: 3000,
      maxResponseBytes: 8192,
      authType: "bearer",
      secret: "merchant_live_secret_token_9988",
      requiresApproval: true,
    });
    expect(created.status).toBe(201);
    const integrationId = created.body.data.id as string;
    expect(created.body.data.hasSecret).toBe(true);
    expect(created.body.data.secretHint).toBe("****9988");
    expect(created.body.data.encryptedSecret).toBeUndefined();

    // Stored secret is encrypted, never plaintext
    const stored = await repositories.externalIntegrations.findByIdInProject(
      orgId,
      projectId,
      integrationId,
    );
    expect(stored?.encryptedSecret).toBeDefined();
    expect(stored?.encryptedSecret).not.toContain("merchant_live_secret_token_9988");

    // Approval required when approved=false
    const unapproved = await owner
      .post(`/v1/projects/${projectId}/integrations/${integrationId}/execute`)
      .send({ path: "/orders/ord_123" });
    expect(unapproved.status).toBe(403);

    // Non-allowlisted path and traversal rejected even when approved
    const disallowedPath = await owner
      .post(`/v1/projects/${projectId}/integrations/${integrationId}/execute`)
      .send({ path: "/admin/users", approved: true });
    expect(disallowedPath.status).toBe(403);

    const traversalPath = await owner
      .post(`/v1/projects/${projectId}/integrations/${integrationId}/execute`)
      .send({ path: "/orders/../admin", approved: true });
    expect(traversalPath.status).toBe(403);

    // Valid allowlisted path + approval succeeds and attaches decrypted bearer token
    const executed = await owner
      .post(`/v1/projects/${projectId}/integrations/${integrationId}/execute`)
      .send({ path: "/orders/ord_123", payload: { includeItems: true }, approved: true });
    expect(executed.status).toBe(200);
    expect(executed.body.data.data).toEqual({ orderId: "ord_123", status: "shipped" });
    expect(capturedCalls).toHaveLength(1);
    expect(capturedCalls[0]!.url).toBe("https://api.merchant.example/orders/ord_123");
    expect(capturedCalls[0]!.headers.authorization).toBe("Bearer merchant_live_secret_token_9988");

    // Audit log must not contain raw secret
    expect(JSON.stringify(repositories.auditLogsList)).not.toContain(
      "merchant_live_secret_token_9988",
    );

    // GovernedToolRegistry integration works cleanly when enabled
    const toolOutcome = await v1.toolRegistry.executeProposedTool(
      {
        toolName: "external_integration",
        rawArguments: { integrationName: "orders_api", path: "/orders/ord_123" },
        agentEnabledTools: ["external_integration"],
      },
      {
        organizationId: orgId,
        projectId,
        actorId: "agent",
        requestId: "req-tool-1",
        approved: true,
      },
    );
    expect(toolOutcome.status).toBe("executed");
    expect(toolOutcome.result?.status).toBe(200);
  });

  it("enforces maxResponseBytes limits, dynamic runtime widget CORS, and cross-organization isolation", async () => {
    const oversizedBody = "x".repeat(4096);
    const { app } = buildIntegrationsTestHarness({
      fetchImpl: async () =>
        new Response(oversizedBody, { status: 200, headers: { "Content-Type": "text/plain" } }),
    });

    const orgA = request.agent(app);
    const orgB = request.agent(app);

    await orgA.post("/v1/auth/register").send({
      email: "a@int.com",
      password: "Password123!",
      name: "Org A",
      organizationName: "Int Org A",
    });
    await orgB.post("/v1/auth/register").send({
      email: "b@int.com",
      password: "Password123!",
      name: "Org B",
      organizationName: "Int Org B",
    });

    const projA = await orgA.post("/v1/projects").send({
      name: "Widget Merchant",
      slug: "widget-merchant",
      allowedOrigins: ["https://shop.merchant.example"],
    });
    const projAId = projA.body.data.id as string;
    const publicId = projA.body.data.publicId as string;

    const created = await orgA.post(`/v1/projects/${projAId}/integrations`).send({
      name: "bounded_get",
      description: "Response size check",
      baseUrl: "https://api.merchant.example",
      allowedPaths: ["/health"],
      method: "GET",
      maxResponseBytes: 1024,
    });
    const intAId = created.body.data.id as string;

    // Response > 1024 bytes is rejected safely
    const bigRes = await orgA
      .post(`/v1/projects/${projAId}/integrations/${intAId}/execute`)
      .send({ path: "/health" });
    expect(bigRes.status).toBe(400);

    // Dynamic CORS allows configured project origin on /v1/runtime/* without credentials
    const runtimeCorsOk = await request(app)
      .post("/v1/runtime/sessions")
      .set("Origin", "https://shop.merchant.example")
      .send({ publicId, channel: "widget" });
    expect(runtimeCorsOk.status).toBe(201);
    expect(runtimeCorsOk.headers["access-control-allow-origin"]).toBe(
      "https://shop.merchant.example",
    );
    expect(runtimeCorsOk.headers["access-control-allow-credentials"]).toBeUndefined();

    // Dashboard endpoints still reject widget origins via CORS
    const adminCorsDenied = await request(app)
      .get("/v1/auth/me")
      .set("Origin", "https://shop.merchant.example");
    expect(adminCorsDenied.status).toBe(403);

    // Org B cannot access or execute Org A integration
    expect((await orgB.get(`/v1/projects/${projAId}/integrations`)).status).toBe(404);
    expect(
      (
        await orgB
          .post(`/v1/projects/${projAId}/integrations/${intAId}/execute`)
          .send({ path: "/health" })
      ).status,
    ).toBe(404);
  });
});
