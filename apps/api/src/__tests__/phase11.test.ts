import { createHash, randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createV1Modules } from "../container.js";
import { createLogger } from "../infrastructure/logger/logger.js";
import { MetricsRegistry } from "../infrastructure/metrics/metrics.js";
import type { ObjectStorageAdapter } from "../infrastructure/storage/object-storage.js";
import { IngestionProcessor } from "../modules/ingestion/ingestion.processor.js";
import { DeterministicStubEmbeddingProvider } from "../providers/embedding.provider.js";
import type { DocumentChunkInput, DocumentChunkRepository } from "../repositories/types.js";
import { createInMemoryRepositories } from "./in-memory-repositories.js";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";

function buildPhase11Harness(options?: { metricsToken?: string }) {
  const repositories = createInMemoryRepositories();
  const metrics = new MetricsRegistry();
  const logger = createLogger("silent");

  const v1 = createV1Modules({
    repositories,
    sessionSecret: TEST_SECRET,
    isProduction: false,
    logger,
    metrics,
    planQuotasOverride: {
      free: {
        monthlyRuntimeMessages: 2,
        monthlyAiTokens: 10_000,
        monthlyToolExecutions: 1,
        maxProjects: 1,
        requestsPerMinute: 60,
      },
    },
  });

  const app = createApp({
    logger,
    allowedOrigins: ["http://localhost:3000"],
    readinessChecks: { checkMongo: async () => true, checkRedis: async () => true },
    metrics,
    metricsToken: options?.metricsToken,
    v1Routers: {
      auth: v1.authRouter,
      organizations: v1.organizationRouter,
      projects: v1.projectRouter,
      knowledgeBases: v1.knowledgeBaseRouter,
      documents: v1.documentRouter,
      runtime: v1.runtimeRouter,
      conversations: v1.conversationsRouter,
      tickets: v1.ticketsRouter,
      analytics: v1.analyticsRouter,
    },
  });

  return { app, v1, repositories, metrics, logger };
}

describe("Phase 11: Usage Metering, Quotas, Analytics, Audit Retention, and Observability", () => {
  it("enforces per-plan project/message/tool quotas, meters ingestion chunks, and computes org/project analytics", async () => {
    const { app, v1, repositories, metrics, logger } = buildPhase11Harness();
    const owner = request.agent(app);

    const reg = await owner.post("/v1/auth/register").send({
      email: "owner@p11.com",
      password: "Password123!",
      name: "P11 Owner",
      organizationName: "P11 Org",
    });
    expect(reg.status).toBe(201);
    const orgId = reg.body.data.organization.id as string;

    // 1st project allowed on free plan (maxProjects: 1)
    const p1 = await owner.post("/v1/projects").send({ name: "Main App", slug: "main-app" });
    expect(p1.status).toBe(201);
    const projectId = p1.body.data.id as string;
    const publicId = p1.body.data.publicId as string;

    // 2nd project blocked by QUOTA_EXCEEDED
    const p2 = await owner.post("/v1/projects").send({ name: "Extra App", slug: "extra-app" });
    expect(p2.status).toBe(429);
    expect(p2.body.error.code).toBe("QUOTA_EXCEEDED");

    // Ingestion processor meters ingestion_chunks
    const kb = await repositories.knowledgeBases.create({ organizationId: orgId, name: "Help KB" });
    const faqText = "Refunds are processed within 5 business days for eligible plans.";
    const faqDoc = await repositories.documents.create({
      organizationId: orgId,
      knowledgeBaseId: kb.id,
      sourceType: "faq",
      title: "Refund FAQ",
      content: faqText,
      contentHash: createHash("sha256").update(faqText).digest("hex"),
    });
    const storage: ObjectStorageAdapter = {
      async putObject(input) {
        return { key: input.key };
      },
      async getObject() {
        return Buffer.from("");
      },
      async deleteObject() {},
      async getSignedDownloadUrl(key) {
        return `https://storage.local/${encodeURIComponent(key)}`;
      },
    };
    const chunksRepo: DocumentChunkRepository = {
      async replaceChunksForDocumentVersion(organizationId, documentId, version, chunks) {
        return chunks.map((chunk: DocumentChunkInput) => ({
          ...chunk,
          organizationId,
          documentId,
          version,
          id: randomUUID(),
          createdAt: new Date(),
        }));
      },
      async listByDocumentInOrg() {
        return [];
      },
      async deleteByDocumentInOrg() {},
    };
    const processor = new IngestionProcessor({
      documents: repositories.documents,
      chunks: chunksRepo,
      storage,
      embeddings: new DeterministicStubEmbeddingProvider(),
      logger,
      usageRecords: repositories.usageRecords,
      metrics,
    });
    const ingested = await processor.processDocumentJob({
      organizationId: orgId,
      knowledgeBaseId: kb.id,
      documentId: faqDoc.id,
      version: faqDoc.version,
      requestId: "req-ing-1",
    });
    expect(ingested.chunkCount).toBeGreaterThanOrEqual(1);

    // GovernedToolRegistry meters tool_execution and enforces tool quota (1)
    const tool1 = await v1.toolRegistry.executeProposedTool(
      {
        toolName: "knowledge_search",
        rawArguments: { query: "refunds" },
        agentEnabledTools: ["knowledge_search"],
      },
      { organizationId: orgId, projectId, actorId: "agent", requestId: "req-tool-1" },
    );
    expect(tool1.status).toBe("executed");

    await expect(
      v1.toolRegistry.executeProposedTool(
        {
          toolName: "knowledge_search",
          rawArguments: { query: "pricing" },
          agentEnabledTools: ["knowledge_search"],
        },
        { organizationId: orgId, projectId, actorId: "agent", requestId: "req-tool-2" },
      ),
    ).rejects.toMatchObject({ code: "QUOTA_EXCEEDED", statusCode: 429 });

    // Runtime chat allows 2 messages (monthlyRuntimeMessages: 2), allows idempotent retry, blocks 3rd
    const ses = await request(app).post("/v1/runtime/sessions").send({ publicId });
    const runtimeToken = ses.body.data.token as string;

    const m1 = await request(app)
      .post("/v1/runtime/chat")
      .set("Authorization", `Bearer ${runtimeToken}`)
      .send({ message: "First message", idempotencyKey: "k-1" });
    expect(m1.status).toBe(200);
    const convId = m1.body.data.conversation.id as string;

    const m2 = await request(app)
      .post("/v1/runtime/chat")
      .set("Authorization", `Bearer ${runtimeToken}`)
      .send({ conversationId: convId, message: "Second message", idempotencyKey: "k-2" });
    expect(m2.status).toBe(200);

    // Idempotent retry of k-2 still succeeds even when quota count == 2
    const retryM2 = await request(app)
      .post("/v1/runtime/chat")
      .set("Authorization", `Bearer ${runtimeToken}`)
      .send({ conversationId: convId, message: "Second message", idempotencyKey: "k-2" });
    expect(retryM2.status).toBe(200);

    // 3rd distinct message fails with QUOTA_EXCEEDED
    const m3 = await request(app)
      .post("/v1/runtime/chat")
      .set("Authorization", `Bearer ${runtimeToken}`)
      .send({ conversationId: convId, message: "Third message", idempotencyKey: "k-3" });
    expect(m3.status).toBe(429);
    expect(m3.body.error.code).toBe("QUOTA_EXCEEDED");

    // Analytics overview reports accurate plan, quotas, usage, conversations, and ingestion counts
    const overview = await owner.get(`/v1/analytics/overview?projectId=${projectId}`);
    expect(overview.status).toBe(200);
    expect(overview.body.data.plan).toBe("free");
    expect(overview.body.data.usage.currentPeriod.runtime_message).toBe(2);
    expect(overview.body.data.usage.currentPeriod.tool_execution).toBe(1);
    expect(overview.body.data.usage.currentPeriod.ingestion_chunks).toBe(ingested.chunkCount);
    expect(overview.body.data.conversations.total).toBe(1);
    expect(overview.body.data.ingestion.totalDocuments).toBe(0); // KB not mapped to project yet
  });

  it("supports audit log browsing, retention purging, protected /metrics, traceparent correlation, and org isolation", async () => {
    const { app, repositories } = buildPhase11Harness({
      metricsToken: "secret-metrics-bearer-123",
    });
    const orgA = request.agent(app);
    const orgB = request.agent(app);

    const regA = await orgA.post("/v1/auth/register").send({
      email: "a@p11.com",
      password: "Password123!",
      name: "A Owner",
      organizationName: "P11 Org A",
    });
    const orgAId = regA.body.data.organization.id as string;

    await orgB.post("/v1/auth/register").send({
      email: "b@p11.com",
      password: "Password123!",
      name: "B Owner",
      organizationName: "P11 Org B",
    });

    const projA = await orgA.post("/v1/projects").send({ name: "P11 A", slug: "p11-a" });
    const projAId = projA.body.data.id as string;

    // Backdate oldest audit log entry for Org A so retention purge removes only old records
    const oldest = repositories.auditLogsList.find((entry) => entry.organizationId === orgAId);
    expect(oldest).toBeTruthy();
    oldest!.createdAt = new Date(Date.now() - 45 * 86_400_000);

    const auditList = await orgA.get("/v1/analytics/audit-logs?limit=20");
    expect(auditList.status).toBe(200);
    expect(auditList.body.data.length).toBeGreaterThanOrEqual(2);

    const purge = await orgA.post("/v1/analytics/audit-logs/retention").send({ retentionDays: 30 });
    expect(purge.status).toBe(200);
    expect(purge.body.data.deletedCount).toBe(1);

    // Org B cannot access Org A project analytics
    const crossOrg = await orgB.get(`/v1/analytics/overview?projectId=${projAId}`);
    expect(crossOrg.status).toBe(404);

    // Metrics endpoint requires valid bearer token when configured, and emits traceparent header
    const noToken = await request(app).get("/metrics");
    expect(noToken.status).toBe(401);
    expect(noToken.headers.traceparent).toMatch(/^00-[a-f0-9]{32}-[a-f0-9]{16}-[a-f0-9]{2}$/);

    const metricsRes = await request(app)
      .get("/metrics")
      .set("Authorization", "Bearer secret-metrics-bearer-123");
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.text).toContain("resolveai_http_requests_total");
    expect(metricsRes.text).toContain("resolveai_quota_rejections_total");
  });
});
