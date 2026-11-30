import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createV1Modules } from "../container.js";
import { createLogger } from "../infrastructure/logger/logger.js";
import type { ObjectStorageAdapter } from "../infrastructure/storage/object-storage.js";
import { chunkText } from "../modules/ingestion/chunker.js";
import { IngestionProcessor } from "../modules/ingestion/ingestion.processor.js";
import type {
  IngestionJobPayload,
  IngestionQueueAdapter,
} from "../modules/ingestion/ingestion.queue.js";
import { DeterministicStubEmbeddingProvider } from "../providers/embedding.provider.js";
import type {
  DocumentChunkInput,
  DocumentChunkRecord,
  DocumentChunkRepository,
} from "../repositories/types.js";
import { assertSafePublicUrl, safeFetchWithRedirects } from "../security/ssrf-guard.js";
import { createInMemoryRepositories } from "./in-memory-repositories.js";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";

function createInMemoryChunkRepo(): DocumentChunkRepository & { items: DocumentChunkRecord[] } {
  const items: DocumentChunkRecord[] = [];
  return {
    items,
    async replaceChunksForDocumentVersion(organizationId, documentId, version, chunks) {
      for (let i = items.length - 1; i >= 0; i--) {
        const c = items[i]!;
        if (
          c.organizationId === organizationId &&
          c.documentId === documentId &&
          c.version === version
        ) {
          items.splice(i, 1);
        }
      }
      const created = chunks.map((chunk: DocumentChunkInput) => ({
        ...chunk,
        id: randomUUID(),
        createdAt: new Date(),
      }));
      items.push(...created);
      return created;
    },
    async listByDocumentInOrg(organizationId, documentId) {
      return items.filter(
        (c) => c.organizationId === organizationId && c.documentId === documentId,
      );
    },
    async deleteByDocumentInOrg(organizationId, documentId) {
      for (let i = items.length - 1; i >= 0; i--) {
        const c = items[i]!;
        if (c.organizationId === organizationId && c.documentId === documentId) {
          items.splice(i, 1);
        }
      }
    },
  };
}

function createInMemoryStorage(): ObjectStorageAdapter {
  const files = new Map<string, Buffer>();
  return {
    async putObject(input) {
      files.set(input.key, input.body);
      return { key: input.key };
    },
    async getObject(key) {
      const buf = files.get(key);
      if (!buf) throw new Error("Missing object");
      return buf;
    },
    async deleteObject(key) {
      files.delete(key);
    },
    async getSignedDownloadUrl(key) {
      return `https://storage.local/${encodeURIComponent(key)}`;
    },
  };
}

describe("Phase 5: SSRF Guard, Chunking, and Asynchronous Ingestion", () => {
  it("blocks localhost, private IPs, metadata IPs, and SSRF redirects", async () => {
    await expect(assertSafePublicUrl("http://localhost:3000")).rejects.toThrow(/blocked/i);
    await expect(assertSafePublicUrl("http://127.0.0.1/admin")).rejects.toThrow(/blocked/i);
    await expect(assertSafePublicUrl("http://169.254.169.254/latest/meta-data")).rejects.toThrow(
      /blocked/i,
    );
    await expect(assertSafePublicUrl("file:///etc/passwd")).rejects.toThrow(/http/i);

    await expect(
      assertSafePublicUrl("https://evil.example.com", async () => [{ address: "10.0.0.5" }]),
    ).rejects.toThrow(/blocked/i);

    const mockFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data" },
      });

    await expect(
      safeFetchWithRedirects("https://public.example.com/start", {
        lookup: async () => [{ address: "93.184.216.34" }],
        fetchImpl: mockFetch,
      }),
    ).rejects.toThrow(/blocked/i);
  });

  it("splits text into overlapping token-aware chunks", () => {
    const words = Array.from({ length: 1200 }, (_, i) => `word${i}`).join(" ");
    const chunks = chunkText(words, { targetTokens: 700, overlapTokens: 100 });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0]!.chunkIndex).toBe(0);
    expect(chunks[1]!.chunkIndex).toBe(1);
  });

  it("processes FAQ ingestion idempotently without duplicating chunks on retries", async () => {
    const repositories = createInMemoryRepositories();
    const chunksRepo = createInMemoryChunkRepo();
    const storage = createInMemoryStorage();
    const logger = createLogger("silent");

    const doc = await repositories.documents.create({
      organizationId: "org-1",
      knowledgeBaseId: "kb-1",
      sourceType: "faq",
      title: "Shipping Policy",
      content: "Orders ship within 2 business days with free tracking worldwide.",
      contentHash: "hash-1",
      version: 1,
      status: "pending",
    });

    const processor = new IngestionProcessor({
      documents: repositories.documents,
      chunks: chunksRepo,
      storage,
      embeddings: new DeterministicStubEmbeddingProvider(),
      logger,
    });

    const payload: IngestionJobPayload = {
      organizationId: "org-1",
      knowledgeBaseId: "kb-1",
      documentId: doc.id,
      version: 1,
      requestId: "req-1",
    };

    const first = await processor.processDocumentJob(payload);
    const second = await processor.processDocumentJob(payload);

    expect(first.chunkCount).toBe(1);
    expect(second.chunkCount).toBe(1);
    expect(chunksRepo.items).toHaveLength(1);

    const updatedDoc = await repositories.documents.findByIdInOrg("org-1", doc.id);
    expect(updatedDoc?.status).toBe("completed");
    expect(updatedDoc?.chunkCount).toBe(1);
  });

  it("marks empty FAQ content as failed with INGESTION_FAILED", async () => {
    const repositories = createInMemoryRepositories();
    const chunksRepo = createInMemoryChunkRepo();
    const processor = new IngestionProcessor({
      documents: repositories.documents,
      chunks: chunksRepo,
      storage: createInMemoryStorage(),
      embeddings: new DeterministicStubEmbeddingProvider(),
      logger: createLogger("silent"),
    });

    const doc = await repositories.documents.create({
      organizationId: "org-1",
      knowledgeBaseId: "kb-1",
      sourceType: "faq",
      title: "Empty FAQ",
      content: "   ",
      contentHash: "empty",
      version: 1,
      status: "pending",
    });

    await expect(
      processor.processDocumentJob({
        organizationId: "org-1",
        knowledgeBaseId: "kb-1",
        documentId: doc.id,
        version: 1,
        requestId: "req-empty",
      }),
    ).rejects.toThrow(/empty/i);

    const failedDoc = await repositories.documents.findByIdInOrg("org-1", doc.id);
    expect(failedDoc?.status).toBe("failed");
    expect(failedDoc?.errorCode).toBe("INGESTION_FAILED");
  });

  it("enqueues website and sync jobs via API and blocks SSRF URLs at registration", async () => {
    const repositories = createInMemoryRepositories();
    const enqueued: IngestionJobPayload[] = [];
    const fakeQueue: IngestionQueueAdapter = {
      async enqueueDocument(payload) {
        enqueued.push(payload);
        return { jobId: `ingestion_${payload.documentId}_v${payload.version}` };
      },
      async close() {},
    };

    const v1 = createV1Modules({
      repositories,
      sessionSecret: TEST_SECRET,
      isProduction: false,
      storage: createInMemoryStorage(),
      ingestionQueue: fakeQueue,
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

    const agent = request.agent(app);
    await agent.post("/v1/auth/register").send({
      email: "owner@ingest.com",
      password: "Password123!",
      name: "Ingest Owner",
      organizationName: "Ingest Org",
    });

    const kbRes = await agent.post("/v1/knowledge-bases").send({ name: "Docs" });
    const kbId = kbRes.body.data.id as string;

    const ssrfRes = await agent
      .post(`/v1/knowledge-bases/${kbId}/websites`)
      .send({ url: "http://127.0.0.1:8080/secret" });
    expect(ssrfRes.status).toBe(403);

    const webRes = await agent
      .post(`/v1/knowledge-bases/${kbId}/websites`)
      .send({ url: "https://example.com/docs", title: "Example Docs" });
    expect(webRes.status).toBe(201);
    expect(enqueued).toHaveLength(1);

    const syncRes = await agent.post(`/v1/knowledge-bases/${kbId}/sync`);
    expect(syncRes.status).toBe(202);
    expect(syncRes.body.data.enqueuedCount).toBe(1);
    expect(enqueued).toHaveLength(2);
  });
});
