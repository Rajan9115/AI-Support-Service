import { randomUUID } from "node:crypto";
import { DEFAULT_GEMINI_EMBEDDING_MODEL, DEFAULT_GEMINI_MODEL } from "@resolveai/shared";
import { describe, expect, it } from "vitest";
import { createLogger } from "../infrastructure/logger/logger.js";
import { evaluateRagDataset } from "../modules/rag/rag.evaluator.js";
import { INSUFFICIENT_EVIDENCE_MESSAGE, RagService } from "../modules/rag/rag.service.js";
import {
  aiProviderError,
  type AiProvider,
  type GenerateTextRequest,
  type GenerateTextResponse,
} from "../providers/ai.provider.js";
import type { DocumentChunkRecord } from "../repositories/types.js";
import {
  cosineSimilarity,
  type VectorSearchRepository,
} from "../repositories/vector-search.repository.js";
import { createInMemoryRepositories } from "./in-memory-repositories.js";

function keywordVector(text: string): number[] {
  const lower = text.toLowerCase();
  const v = new Array<number>(768).fill(0);
  if (lower.includes("refund") || lower.includes("return")) v[0] = 1;
  if (lower.includes("shipping") || lower.includes("delivery")) v[1] = 1;
  if (lower.includes("secret") || lower.includes("other-tenant")) v[2] = 1;
  if (lower.includes("unmapped")) v[3] = 1;
  const norm = Math.sqrt(v.reduce((s, n) => s + n * n, 0)) || 1;
  return v.map((n) => n / norm);
}

function createFakeAiProvider(overrides?: Partial<AiProvider>): AiProvider {
  return {
    providerName: "gemini-fake",
    defaultModel: DEFAULT_GEMINI_MODEL,
    model: DEFAULT_GEMINI_EMBEDDING_MODEL,
    dimensions: 768,
    async embedTexts(texts) {
      return {
        embeddings: texts.map(keywordVector),
        model: DEFAULT_GEMINI_EMBEDDING_MODEL,
        dimensions: 768,
      };
    },
    async generateText(request: GenerateTextRequest): Promise<GenerateTextResponse> {
      const hasRefund = request.systemInstruction.toLowerCase().includes("30 days");
      return {
        text: hasRefund
          ? "You can request a refund within 30 days of purchase."
          : "Based on our documentation, orders ship in 2 business days.",
        toolCalls: [],
        provider: "gemini-fake",
        model: request.model ?? DEFAULT_GEMINI_MODEL,
        usage: { inputTokens: 120, outputTokens: 20, totalTokens: 140 },
        latencyMs: 15,
      };
    },
    async *streamText() {
      yield { textDelta: "", done: true };
    },
    ...overrides,
  };
}

function createInMemoryVectorSearch(chunks: DocumentChunkRecord[]): VectorSearchRepository {
  return {
    async searchSimilarChunks(params) {
      const allowedKbSet = new Set(params.knowledgeBaseIds);
      return chunks
        .filter(
          (c) => c.organizationId === params.organizationId && allowedKbSet.has(c.knowledgeBaseId),
        )
        .map((c) => ({
          chunkId: c.id,
          documentId: c.documentId,
          knowledgeBaseId: c.knowledgeBaseId,
          content: c.content,
          metadata: c.metadata,
          score: cosineSimilarity(params.queryEmbedding, c.embedding),
        }))
        .filter((m) => m.score >= params.minScore)
        .sort((a, b) => b.score - a.score)
        .slice(0, params.topK);
    },
  };
}

describe("Phase 6: Gemini Provider, Vector Search Isolation, RAG, and Evaluation", () => {
  it("retrieves only tenant-owned and project-mapped knowledge bases with citations", async () => {
    const repos = createInMemoryRepositories();
    const orgA = await repos.organizations.create({ name: "Org A", slug: "org-a" });
    const orgB = await repos.organizations.create({ name: "Org B", slug: "org-b" });

    const projA = await repos.projects.create({
      organizationId: orgA.id,
      name: "Proj A",
      slug: "proj-a",
      publicId: "proj_pub_a",
      allowedOrigins: [],
    });

    const kbMapped = await repos.knowledgeBases.create({ organizationId: orgA.id, name: "Mapped" });
    const kbUnmapped = await repos.knowledgeBases.create({
      organizationId: orgA.id,
      name: "Unmapped",
    });
    const kbOrgB = await repos.knowledgeBases.create({ organizationId: orgB.id, name: "Org B KB" });

    await repos.projectKnowledgeBases.mapKnowledgeBase({
      organizationId: orgA.id,
      projectId: projA.id,
      knowledgeBaseId: kbMapped.id,
      enabled: true,
    });

    const chunks: DocumentChunkRecord[] = [
      {
        id: randomUUID(),
        organizationId: orgA.id,
        knowledgeBaseId: kbMapped.id,
        documentId: "doc-refund",
        version: 1,
        chunkIndex: 0,
        content: "Refunds are allowed within 30 days of purchase.",
        tokenCount: 10,
        embedding: keywordVector("refund"),
        embeddingModel: DEFAULT_GEMINI_EMBEDDING_MODEL,
        metadata: { title: "Refund Policy" },
        createdAt: new Date(),
      },
      {
        id: randomUUID(),
        organizationId: orgA.id,
        knowledgeBaseId: kbUnmapped.id,
        documentId: "doc-unmapped",
        version: 1,
        chunkIndex: 0,
        content: "Unmapped secret refund override.",
        tokenCount: 6,
        embedding: keywordVector("refund unmapped"),
        embeddingModel: DEFAULT_GEMINI_EMBEDDING_MODEL,
        metadata: { title: "Unmapped" },
        createdAt: new Date(),
      },
      {
        id: randomUUID(),
        organizationId: orgB.id,
        knowledgeBaseId: kbOrgB.id,
        documentId: "doc-org-b",
        version: 1,
        chunkIndex: 0,
        content: "Org B confidential refund policy.",
        tokenCount: 6,
        embedding: keywordVector("refund other-tenant"),
        embeddingModel: DEFAULT_GEMINI_EMBEDDING_MODEL,
        metadata: { title: "Org B Secret" },
        createdAt: new Date(),
      },
    ];

    const rag = new RagService({
      projects: repos.projects,
      knowledgeBases: repos.knowledgeBases,
      projectKnowledgeBases: repos.projectKnowledgeBases,
      vectorSearch: createInMemoryVectorSearch(chunks),
      aiProvider: createFakeAiProvider(),
      logger: createLogger("silent"),
    });

    const result = await rag.answerQuestion({
      organizationId: orgA.id,
      projectId: projA.id,
      question: "What is your refund policy?",
      requestId: "req-rag-1",
    });

    expect(result.grounded).toBe(true);
    expect(result.shouldEscalate).toBe(false);
    expect(result.citations).toHaveLength(1);
    expect(result.citations[0]!.documentId).toBe("doc-refund");
    expect(result.metadata.provider).toBe("gemini-fake");
  });

  it("refuses and flags escalation when evidence is insufficient", async () => {
    const repos = createInMemoryRepositories();
    const org = await repos.organizations.create({ name: "Org", slug: "org" });
    const proj = await repos.projects.create({
      organizationId: org.id,
      name: "Proj",
      slug: "proj",
      publicId: "proj_pub_1",
      allowedOrigins: [],
    });
    const kb = await repos.knowledgeBases.create({ organizationId: org.id, name: "KB" });
    await repos.projectKnowledgeBases.mapKnowledgeBase({
      organizationId: org.id,
      projectId: proj.id,
      knowledgeBaseId: kb.id,
      enabled: true,
    });

    let llmCalled = false;
    const rag = new RagService({
      projects: repos.projects,
      knowledgeBases: repos.knowledgeBases,
      projectKnowledgeBases: repos.projectKnowledgeBases,
      vectorSearch: createInMemoryVectorSearch([]),
      aiProvider: createFakeAiProvider({
        async generateText() {
          llmCalled = true;
          throw new Error("Should not call LLM when retrieval is empty");
        },
      }),
      logger: createLogger("silent"),
    });

    const res = await rag.answerQuestion({
      organizationId: org.id,
      projectId: proj.id,
      question: "Do you offer helicopter delivery?",
      requestId: "req-rag-empty",
    });

    expect(llmCalled).toBe(false);
    expect(res.grounded).toBe(false);
    expect(res.shouldEscalate).toBe(true);
    expect(res.escalationReason).toBe("insufficient_knowledge");
    expect(res.answer).toBe(INSUFFICIENT_EVIDENCE_MESSAGE);
  });

  it("propagates AI provider failures safely as AI_PROVIDER_ERROR and runs evaluation harness", async () => {
    const repos = createInMemoryRepositories();
    const org = await repos.organizations.create({ name: "Org Eval", slug: "org-eval" });
    const proj = await repos.projects.create({
      organizationId: org.id,
      name: "Eval Proj",
      slug: "eval-proj",
      publicId: "proj_pub_eval",
      allowedOrigins: [],
    });
    const kb = await repos.knowledgeBases.create({ organizationId: org.id, name: "Eval KB" });
    await repos.projectKnowledgeBases.mapKnowledgeBase({
      organizationId: org.id,
      projectId: proj.id,
      knowledgeBaseId: kb.id,
      enabled: true,
    });

    const chunks: DocumentChunkRecord[] = [
      {
        id: randomUUID(),
        organizationId: org.id,
        knowledgeBaseId: kb.id,
        documentId: "doc-refund-eval",
        version: 1,
        chunkIndex: 0,
        content: "Customers may request a refund within 30 days.",
        tokenCount: 9,
        embedding: keywordVector("refund"),
        embeddingModel: DEFAULT_GEMINI_EMBEDDING_MODEL,
        metadata: { title: "Refund Policy" },
        createdAt: new Date(),
      },
    ];

    const failingRag = new RagService({
      projects: repos.projects,
      knowledgeBases: repos.knowledgeBases,
      projectKnowledgeBases: repos.projectKnowledgeBases,
      vectorSearch: createInMemoryVectorSearch(chunks),
      aiProvider: createFakeAiProvider({
        async generateText() {
          throw aiProviderError("AI provider quota exceeded.", { retryable: true });
        },
      }),
      logger: createLogger("silent"),
    });

    await expect(
      failingRag.answerQuestion({
        organizationId: org.id,
        projectId: proj.id,
        question: "refund policy?",
        requestId: "req-fail",
      }),
    ).rejects.toMatchObject({ code: "AI_PROVIDER_ERROR", statusCode: 502 });

    const healthyRag = new RagService({
      projects: repos.projects,
      knowledgeBases: repos.knowledgeBases,
      projectKnowledgeBases: repos.projectKnowledgeBases,
      vectorSearch: createInMemoryVectorSearch(chunks),
      aiProvider: createFakeAiProvider(),
      logger: createLogger("silent"),
    });

    const report = await evaluateRagDataset(healthyRag, {
      organizationId: org.id,
      projectId: proj.id,
      cases: [
        {
          id: "case-1",
          question: "How do refunds work?",
          expectedDocumentId: "doc-refund-eval",
          expectedAnswerSubstrings: ["30 days"],
          expectInsufficientEvidence: false,
        },
        {
          id: "case-2",
          question: "What is your stock ticker?",
          expectInsufficientEvidence: true,
        },
      ],
    });

    expect(report.passRate).toBe(1);
    expect(report.citationAccuracy).toBe(1);
    expect(report.refusalAccuracy).toBe(1);
  });
});
