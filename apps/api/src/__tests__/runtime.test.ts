import { randomUUID } from "node:crypto";
import { DEFAULT_GEMINI_EMBEDDING_MODEL, DEFAULT_GEMINI_MODEL } from "@resolveai/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createV1Modules } from "../container.js";
import { createLogger } from "../infrastructure/logger/logger.js";
import type {
  AiProvider,
  GenerateTextRequest,
  GenerateTextResponse,
} from "../providers/ai.provider.js";
import type { DocumentChunkRecord } from "../repositories/types.js";
import {
  cosineSimilarity,
  type VectorSearchRepository,
} from "../repositories/vector-search.repository.js";
import { createInMemoryRepositories } from "./in-memory-repositories.js";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";

function createHarness() {
  const repositories = createInMemoryRepositories();
  const chunks: DocumentChunkRecord[] = [];

  const fakeAi: AiProvider = {
    providerName: "gemini-fake",
    defaultModel: DEFAULT_GEMINI_MODEL,
    model: DEFAULT_GEMINI_EMBEDDING_MODEL,
    dimensions: 768,
    async embedTexts(texts) {
      return {
        embeddings: texts.map(() => [1, ...new Array<number>(767).fill(0)]),
        model: DEFAULT_GEMINI_EMBEDDING_MODEL,
        dimensions: 768,
      };
    },
    async generateText(req: GenerateTextRequest): Promise<GenerateTextResponse> {
      return {
        text: "Refunds are eligible within 30 days of purchase.",
        toolCalls: [],
        provider: "gemini-fake",
        model: req.model ?? DEFAULT_GEMINI_MODEL,
        usage: { inputTokens: 100, outputTokens: 15, totalTokens: 115 },
        latencyMs: 10,
      };
    },
    async *streamText() {
      yield { textDelta: "Refunds are ", done: false };
      yield { textDelta: "eligible within 30 days.", done: false };
      yield { textDelta: "", done: true };
    },
  };

  const vectorSearch: VectorSearchRepository = {
    async searchSimilarChunks(params) {
      const kbSet = new Set(params.knowledgeBaseIds);
      return chunks
        .filter((c) => c.organizationId === params.organizationId && kbSet.has(c.knowledgeBaseId))
        .map((c) => ({
          chunkId: c.id,
          documentId: c.documentId,
          knowledgeBaseId: c.knowledgeBaseId,
          content: c.content,
          metadata: c.metadata,
          score: cosineSimilarity(params.queryEmbedding, c.embedding),
        }))
        .filter((m) => m.score >= params.minScore)
        .slice(0, params.topK);
    },
  };

  const v1 = createV1Modules({
    repositories,
    sessionSecret: TEST_SECRET,
    isProduction: false,
    aiProvider: fakeAi,
    vectorSearch,
    logger: createLogger("silent"),
  });

  const app = createApp({
    logger: createLogger("silent"),
    allowedOrigins: ["http://localhost:3000", "https://customer.example.com"],
    readinessChecks: { checkMongo: async () => true, checkRedis: async () => true },
    v1Routers: {
      auth: v1.authRouter,
      organizations: v1.organizationRouter,
      projects: v1.projectRouter,
      knowledgeBases: v1.knowledgeBaseRouter,
      documents: v1.documentRouter,
      runtime: v1.runtimeRouter,
    },
  });

  return { app, repositories, chunks };
}

describe("Phase 8: Runtime Sessions, Chat Persistence, Idempotency, Streaming, and Isolation", () => {
  it("validates origin for runtime sessions, persists chat & usage, and deduplicates idempotent retries", async () => {
    const { app, repositories, chunks } = createHarness();
    const owner = request.agent(app);

    const reg = await owner.post("/v1/auth/register").send({
      email: "owner@runtime.com",
      password: "Password123!",
      name: "Runtime Owner",
      organizationName: "Runtime Org",
    });
    const orgId = reg.body.data.organization.id as string;

    const projRes = await owner.post("/v1/projects").send({
      name: "Widget Site",
      slug: "widget-site",
      allowedOrigins: ["https://customer.example.com"],
    });
    const projectId = projRes.body.data.id as string;
    const publicId = projRes.body.data.publicId as string;

    const kb = await repositories.knowledgeBases.create({ organizationId: orgId, name: "Docs" });
    await repositories.projectKnowledgeBases.mapKnowledgeBase({
      organizationId: orgId,
      projectId,
      knowledgeBaseId: kb.id,
      enabled: true,
    });
    chunks.push({
      id: randomUUID(),
      organizationId: orgId,
      knowledgeBaseId: kb.id,
      documentId: "doc-1",
      version: 1,
      chunkIndex: 0,
      content: "Refunds are eligible within 30 days of purchase.",
      tokenCount: 9,
      embedding: [1, ...new Array<number>(767).fill(0)],
      embeddingModel: DEFAULT_GEMINI_EMBEDDING_MODEL,
      metadata: { title: "Refunds" },
      createdAt: new Date(),
    });

    // Unauthenticated chat fails
    const unauthChat = await request(app).post("/v1/runtime/chat").send({ message: "Hi" });
    expect(unauthChat.status).toBe(401);

    // Disallowed origin cannot create runtime session
    const badOrigin = await request(app)
      .post("/v1/runtime/sessions")
      .set("Origin", "https://evil.example.com")
      .send({ publicId });
    expect(badOrigin.status).toBe(403);

    // Allowed origin exchanges publicId for short-lived runtime token
    const sessionRes = await request(app)
      .post("/v1/runtime/sessions")
      .set("Origin", "https://customer.example.com")
      .send({ publicId, endUserId: "cust_42", channel: "widget" });
    expect(sessionRes.status).toBe(201);
    const runtimeToken = sessionRes.body.data.token as string;

    // First chat message with idempotencyKey
    const chat1 = await request(app)
      .post("/v1/runtime/chat")
      .set("Authorization", `Bearer ${runtimeToken}`)
      .send({ message: "How do refunds work?", idempotencyKey: "msg-idem-1", channel: "widget" });
    expect(chat1.status).toBe(200);
    expect(chat1.body.data.assistantMessage.citations).toHaveLength(1);
    const conversationId = chat1.body.data.conversation.id as string;

    // Duplicate retry with same idempotencyKey returns existing messages without duplicating
    const chatRetry = await request(app)
      .post("/v1/runtime/chat")
      .set("Authorization", `Bearer ${runtimeToken}`)
      .send({
        conversationId,
        message: "How do refunds work?",
        idempotencyKey: "msg-idem-1",
      });
    expect(chatRetry.status).toBe(200);
    expect(chatRetry.body.data.userMessage.id).toBe(chat1.body.data.userMessage.id);
    expect(chatRetry.body.data.assistantMessage.id).toBe(chat1.body.data.assistantMessage.id);

    const convRes = await request(app)
      .get(`/v1/runtime/conversations/${conversationId}`)
      .set("Authorization", `Bearer ${runtimeToken}`);
    expect(convRes.status).toBe(200);
    expect(convRes.body.data.messages).toHaveLength(2);

    const usage = await repositories.usageRecords.listByOrg(orgId);
    expect(usage.map((u) => u.metricType).sort()).toEqual([
      "ai_input_tokens",
      "ai_output_tokens",
      "runtime_message",
    ]);

    // Feedback and end conversation
    const feedbackRes = await request(app)
      .post(`/v1/runtime/conversations/${conversationId}/feedback`)
      .set("Authorization", `Bearer ${runtimeToken}`)
      .send({ rating: "positive", comment: "Very helpful" });
    expect(feedbackRes.status).toBe(200);
    expect(feedbackRes.body.data.feedback.rating).toBe("positive");

    const endRes = await request(app)
      .post(`/v1/runtime/conversations/${conversationId}/end`)
      .set("Authorization", `Bearer ${runtimeToken}`);
    expect(endRes.status).toBe(200);
    expect(endRes.body.data.status).toBe("closed");

    // Cannot chat on closed conversation
    const closedChat = await request(app)
      .post("/v1/runtime/chat")
      .set("Authorization", `Bearer ${runtimeToken}`)
      .send({ conversationId, message: "Still there?" });
    expect(closedChat.status).toBe(400);
  });

  it("streams SSE chat responses and prevents cross-project conversation access", async () => {
    const { app, repositories, chunks } = createHarness();
    const ownerA = request.agent(app);
    const ownerB = request.agent(app);

    const regA = await ownerA.post("/v1/auth/register").send({
      email: "a@stream.com",
      password: "Password123!",
      name: "A",
      organizationName: "Stream Org A",
    });
    const orgAId = regA.body.data.organization.id as string;

    await ownerB.post("/v1/auth/register").send({
      email: "b@stream.com",
      password: "Password123!",
      name: "B",
      organizationName: "Stream Org B",
    });

    const pA = await ownerA.post("/v1/projects").send({ name: "Proj A", slug: "proj-a" });
    const pB = await ownerB.post("/v1/projects").send({ name: "Proj B", slug: "proj-b" });

    const kbA = await repositories.knowledgeBases.create({ organizationId: orgAId, name: "KB A" });
    await repositories.projectKnowledgeBases.mapKnowledgeBase({
      organizationId: orgAId,
      projectId: pA.body.data.id,
      knowledgeBaseId: kbA.id,
      enabled: true,
    });
    chunks.push({
      id: randomUUID(),
      organizationId: orgAId,
      knowledgeBaseId: kbA.id,
      documentId: "doc-stream",
      version: 1,
      chunkIndex: 0,
      content: "Refunds are eligible within 30 days.",
      tokenCount: 6,
      embedding: [1, ...new Array<number>(767).fill(0)],
      embeddingModel: DEFAULT_GEMINI_EMBEDDING_MODEL,
      metadata: { title: "Refunds" },
      createdAt: new Date(),
    });

    const sesA = await request(app)
      .post("/v1/runtime/sessions")
      .send({ publicId: pA.body.data.publicId });
    const tokenA = sesA.body.data.token as string;

    const sesB = await request(app)
      .post("/v1/runtime/sessions")
      .send({ publicId: pB.body.data.publicId });
    const tokenB = sesB.body.data.token as string;

    const streamRes = await request(app)
      .post("/v1/runtime/chat/stream")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ message: "Refund window?" });
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers["content-type"]).toContain("text/event-stream");
    expect(streamRes.text).toContain('"type":"delta"');
    expect(streamRes.text).toContain("Refunds are ");
    expect(streamRes.text).toContain('"type":"done"');

    const lines = streamRes.text
      .split("\n")
      .filter((l) => l.startsWith("data: "))
      .map((l) => JSON.parse(l.slice(6)));
    const metaEvent = lines.find((e) => e.type === "meta");
    const convId = metaEvent.conversationId as string;

    // Project B token cannot read Project A's conversation
    const crossRead = await request(app)
      .get(`/v1/runtime/conversations/${convId}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(crossRead.status).toBe(404);
  });
});
