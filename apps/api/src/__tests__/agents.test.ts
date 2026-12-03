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

function createHarness(aiOverrides?: { defaultModel?: string; embeddingModel?: string }) {
  const repositories = createInMemoryRepositories();
  const chunks: DocumentChunkRecord[] = [];
  const defaultChatModel = aiOverrides?.defaultModel ?? DEFAULT_GEMINI_MODEL;
  const defaultEmbedModel = aiOverrides?.embeddingModel ?? DEFAULT_GEMINI_EMBEDDING_MODEL;

  const fakeAi: AiProvider = {
    providerName: "gemini-fake",
    defaultModel: defaultChatModel,
    model: defaultEmbedModel,
    dimensions: 768,
    async embedTexts(texts) {
      return {
        embeddings: texts.map(() => [1, ...new Array<number>(767).fill(0)]),
        model: defaultEmbedModel,
        dimensions: 768,
      };
    },
    async generateText(req: GenerateTextRequest): Promise<GenerateTextResponse> {
      return {
        text: "Support hours are 9am-5pm UTC.",
        toolCalls: [],
        provider: "gemini-fake",
        model: req.model ?? defaultChatModel,
        usage: { inputTokens: 80, outputTokens: 12, totalTokens: 92 },
        latencyMs: 5,
      };
    },
    async *streamText() {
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
    allowedOrigins: ["http://localhost:3000"],
    readinessChecks: { checkMongo: async () => true, checkRedis: async () => true },
    v1Routers: {
      auth: v1.authRouter,
      organizations: v1.organizationRouter,
      projects: v1.projectRouter,
      knowledgeBases: v1.knowledgeBaseRouter,
      documents: v1.documentRouter,
    },
  });

  return { app, repositories, chunks };
}

describe("Phase 7: Agent Configuration, Prompt Versioning, Governed Tools, and Escalation", () => {
  it("configures an agent, versions prompts, and rolls back to an earlier prompt version", async () => {
    const { app } = createHarness();
    const agent = request.agent(app);

    await agent.post("/v1/auth/register").send({
      email: "owner@agent.com",
      password: "Password123!",
      name: "Agent Owner",
      organizationName: "Agent Org",
    });

    const projRes = await agent.post("/v1/projects").send({ name: "Helpdesk", slug: "helpdesk" });
    const projectId = projRes.body.data.id as string;

    const createAgentRes = await agent.post(`/v1/projects/${projectId}/agent`).send({
      name: "Support Bot",
      tone: "friendly",
      systemPrompt: "Prompt v1 instructions.",
    });
    expect(createAgentRes.status).toBe(200);
    const v1PromptId = createAgentRes.body.data.activePromptVersionId as string;
    expect(v1PromptId).toBeTruthy();

    const v2Res = await agent.post(`/v1/projects/${projectId}/agent/prompts`).send({
      systemPrompt: "Prompt v2 instructions.",
      activate: true,
    });
    expect(v2Res.status).toBe(201);
    expect(v2Res.body.data.version).toBe(2);

    // Roll back to v1
    const rollbackRes = await agent.post(
      `/v1/projects/${projectId}/agent/prompts/${v1PromptId}/activate`,
    );
    expect(rollbackRes.status).toBe(200);
    expect(rollbackRes.body.data.activePromptVersionId).toBe(v1PromptId);
  });

  it("enforces tool allowlists, schema validation, approval gates, and SSRF endpoint checks", async () => {
    const { app } = createHarness();
    const agent = request.agent(app);

    await agent.post("/v1/auth/register").send({
      email: "owner@tools.com",
      password: "Password123!",
      name: "Tools Owner",
      organizationName: "Tools Org",
    });

    const projRes = await agent.post("/v1/projects").send({ name: "Tools App", slug: "tools-app" });
    const projectId = projRes.body.data.id as string;

    await agent.post(`/v1/projects/${projectId}/agent`).send({
      name: "Tools Bot",
      enabledTools: ["create_support_ticket", "request_handover"],
    });

    // Unregistered / disabled tool is rejected
    const disabledToolRes = await agent.post(`/v1/projects/${projectId}/agent/test`).send({
      message: "Check something",
      proposedToolCalls: [{ name: "exec_shell", arguments: { cmd: "ls" } }],
    });
    expect(disabledToolRes.status).toBe(403);

    // Invalid tool arguments are rejected
    const invalidArgsRes = await agent.post(`/v1/projects/${projectId}/agent/test`).send({
      message: "Create ticket",
      proposedToolCalls: [{ name: "create_support_ticket", arguments: { title: "x" } }],
    });
    expect(invalidArgsRes.status).toBe(400);

    // Sensitive tool requires explicit approval
    const needsApprovalRes = await agent.post(`/v1/projects/${projectId}/agent/test`).send({
      message: "Create ticket",
      proposedToolCalls: [
        { name: "create_support_ticket", arguments: { title: "Billing discrepancy" } },
      ],
    });
    expect(needsApprovalRes.status).toBe(200);
    expect(needsApprovalRes.body.data.toolExecutions[0].status).toBe("approval_required");

    // Executes once approved
    const approvedRes = await agent.post(`/v1/projects/${projectId}/agent/test`).send({
      message: "Create ticket",
      proposedToolCalls: [
        {
          name: "create_support_ticket",
          arguments: { title: "Billing discrepancy", priority: "high" },
          approved: true,
          idempotencyKey: "idem-1",
        },
      ],
    });
    expect(approvedRes.status).toBe(200);
    expect(approvedRes.body.data.toolExecutions[0].status).toBe("executed");

    // SSRF endpoint rejected when configuring external tool
    const ssrfToolRes = await agent.post(`/v1/projects/${projectId}/agent/tools`).send({
      name: "order_lookup",
      description: "Lookup order",
      allowedEndpoint: "http://127.0.0.1:9000/orders",
    });
    expect(ssrfToolRes.status).toBe(403);
  });

  it("triggers human handover on customer request, sensitive keywords, and isolates tenants", async () => {
    const { app, repositories, chunks } = createHarness();
    const orgAAgent = request.agent(app);
    const orgBAgent = request.agent(app);

    const regA = await orgAAgent.post("/v1/auth/register").send({
      email: "a@esc.com",
      password: "Password123!",
      name: "Org A",
      organizationName: "Esc Org A",
    });
    const orgAId = regA.body.data.organization.id as string;

    await orgBAgent.post("/v1/auth/register").send({
      email: "b@esc.com",
      password: "Password123!",
      name: "Org B",
      organizationName: "Esc Org B",
    });

    const projRes = await orgAAgent.post("/v1/projects").send({ name: "Esc App", slug: "esc" });
    const projectId = projRes.body.data.id as string;

    await orgAAgent.post(`/v1/projects/${projectId}/agent`).send({
      name: "Esc Bot",
      handoverRules: {
        allowCustomerRequest: true,
        minConfidenceScore: 0.65,
        sensitiveKeywords: ["chargeback", "fraud"],
      },
    });

    const kb = await repositories.knowledgeBases.create({ organizationId: orgAId, name: "KB" });
    await repositories.projectKnowledgeBases.mapKnowledgeBase({
      organizationId: orgAId,
      projectId,
      knowledgeBaseId: kb.id,
      enabled: true,
    });
    chunks.push({
      id: randomUUID(),
      organizationId: orgAId,
      knowledgeBaseId: kb.id,
      documentId: "doc-hours",
      version: 1,
      chunkIndex: 0,
      content: "Support hours are 9am-5pm UTC.",
      tokenCount: 6,
      embedding: [1, ...new Array<number>(767).fill(0)],
      embeddingModel: DEFAULT_GEMINI_EMBEDDING_MODEL,
      metadata: { title: "Hours" },
      createdAt: new Date(),
    });

    const humanReq = await orgAAgent.post(`/v1/projects/${projectId}/agent/test`).send({
      message: "Please let me talk to a human agent.",
    });
    expect(humanReq.status).toBe(200);
    expect(humanReq.body.data.escalation).toEqual({
      shouldEscalate: true,
      reason: "customer_requested_human",
    });

    const keywordReq = await orgAAgent.post(`/v1/projects/${projectId}/agent/test`).send({
      message: "I will file a chargeback if not resolved.",
    });
    expect(keywordReq.status).toBe(200);
    expect(keywordReq.body.data.escalation).toEqual({
      shouldEscalate: true,
      reason: "sensitive_topic",
      matchedKeyword: "chargeback",
    });

    const normalReq = await orgAAgent.post(`/v1/projects/${projectId}/agent/test`).send({
      message: "What are your support hours?",
    });
    expect(normalReq.status).toBe(200);
    expect(normalReq.body.data.grounded).toBe(true);
    expect(normalReq.body.data.escalation.shouldEscalate).toBe(false);

    // Org B cannot access Org A's agent config
    const crossAgent = await orgBAgent.get(`/v1/projects/${projectId}/agent`);
    expect(crossAgent.status).toBe(404);
  });

  it("propagates env-configured Gemini models into new agents and KBs without overwriting explicit model selections", async () => {
    const customModel = "gemini-3.6-flash";
    const customEmbedModel = "gemini-embedding-2";
    const { app } = createHarness({ defaultModel: customModel, embeddingModel: customEmbedModel });
    const agent = request.agent(app);

    await agent.post("/v1/auth/register").send({
      email: "owner-env@example.com",
      password: "Password123!",
      name: "Env Owner",
      organizationName: "Env Org",
    });

    const projRes = await agent.post("/v1/projects").send({ name: "Env Proj", slug: "env-proj" });
    const projectId = projRes.body.data.id as string;

    const kbRes = await agent.post("/v1/knowledge-bases").send({ name: "Env KB" });
    expect(kbRes.status).toBe(201);
    expect(kbRes.body.data.embeddingModel).toBe(customEmbedModel);

    // Dashboard omits modelName -> picks up configured AI default model
    const initAgentRes = await agent
      .post(`/v1/projects/${projectId}/agent`)
      .send({ name: "Support Bot", tone: "friendly" });
    expect(initAgentRes.status).toBe(200);
    expect(initAgentRes.body.data.modelName).toBe(customModel);

    // Explicit per-project modelName update is preserved on subsequent tone-only updates
    const overrideRes = await agent
      .post(`/v1/projects/${projectId}/agent`)
      .send({ name: "Support Bot", modelName: "gemini-3.5-flash" });
    expect(overrideRes.status).toBe(200);
    expect(overrideRes.body.data.modelName).toBe("gemini-3.5-flash");

    const toneOnlyRes = await agent
      .post(`/v1/projects/${projectId}/agent`)
      .send({ name: "Support Bot", tone: "concise" });
    expect(toneOnlyRes.status).toBe(200);
    expect(toneOnlyRes.body.data.modelName).toBe("gemini-3.5-flash");
  });
});
