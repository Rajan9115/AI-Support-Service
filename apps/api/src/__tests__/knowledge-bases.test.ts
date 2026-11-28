import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createV1Modules } from "../container.js";
import { createLogger } from "../infrastructure/logger/logger.js";
import type { ObjectStorageAdapter } from "../infrastructure/storage/object-storage.js";
import { createInMemoryRepositories } from "./in-memory-repositories.js";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";

function createInMemoryStorage(): ObjectStorageAdapter & { files: Map<string, Buffer> } {
  const files = new Map<string, Buffer>();
  return {
    files,
    async putObject(input) {
      files.set(input.key, input.body);
      return { key: input.key };
    },
    async getObject(key) {
      const buf = files.get(key);
      if (!buf) throw new Error("Not found");
      return buf;
    },
    async deleteObject(key) {
      files.delete(key);
    },
    async getSignedDownloadUrl(key) {
      return `https://storage.local/signed/${encodeURIComponent(key)}`;
    },
  };
}

function buildTestHarness() {
  const repositories = createInMemoryRepositories();
  const storage = createInMemoryStorage();
  const v1 = createV1Modules({
    repositories,
    sessionSecret: TEST_SECRET,
    isProduction: false,
    storage,
  });

  const app = createApp({
    logger: createLogger("silent"),
    allowedOrigins: ["http://localhost:3000"],
    readinessChecks: {
      checkMongo: async () => true,
      checkRedis: async () => true,
    },
    v1Routers: {
      auth: v1.authRouter,
      organizations: v1.organizationRouter,
      projects: v1.projectRouter,
      knowledgeBases: v1.knowledgeBaseRouter,
      documents: v1.documentRouter,
    },
  });

  return { app, storage };
}

describe("Phase 4: Knowledge Bases, Project Mapping, and Secure Source Registration", () => {
  it("shares one KB across multiple projects in the same org and blocks cross-org mapping", async () => {
    const { app } = buildTestHarness();
    const orgAAgent = request.agent(app);
    const orgBAgent = request.agent(app);

    await orgAAgent.post("/v1/auth/register").send({
      email: "owner@kb-a.com",
      password: "Password123!",
      name: "Owner A",
      organizationName: "KB Org A",
    });

    await orgBAgent.post("/v1/auth/register").send({
      email: "owner@kb-b.com",
      password: "Password123!",
      name: "Owner B",
      organizationName: "KB Org B",
    });

    const p1 = await orgAAgent.post("/v1/projects").send({ name: "Web", slug: "web" });
    const p2 = await orgAAgent.post("/v1/projects").send({ name: "Mobile", slug: "mobile" });
    const kb = await orgAAgent
      .post("/v1/knowledge-bases")
      .send({ name: "Shared Docs", description: "Company help docs" });

    expect(kb.status).toBe(201);
    const kbId = kb.body.data.id as string;

    const map1 = await orgAAgent.post(`/v1/projects/${p1.body.data.id}/knowledge-bases/${kbId}`);
    const map2 = await orgAAgent.post(`/v1/projects/${p2.body.data.id}/knowledge-bases/${kbId}`);
    expect(map1.status).toBe(201);
    expect(map2.status).toBe(201);

    const detail = await orgAAgent.get(`/v1/knowledge-bases/${kbId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.connectedProjects).toHaveLength(2);

    // Org B cannot map Org A's knowledge base to Org B's project
    const pB = await orgBAgent.post("/v1/projects").send({ name: "Org B App", slug: "org-b" });
    const crossMap = await orgBAgent.post(
      `/v1/projects/${pB.body.data.id}/knowledge-bases/${kbId}`,
    );
    expect(crossMap.status).toBe(404);
  });

  it("validates file signatures, stores uploads privately, and manages FAQ versions", async () => {
    const { app, storage } = buildTestHarness();
    const agent = request.agent(app);

    await agent.post("/v1/auth/register").send({
      email: "owner@uploads.com",
      password: "Password123!",
      name: "Upload Owner",
      organizationName: "Upload Org",
    });

    const kb = await agent.post("/v1/knowledge-bases").send({ name: "Support KB" });
    const kbId = kb.body.data.id as string;

    // Valid PDF upload (%PDF- magic bytes)
    const pdfRes = await agent
      .post(`/v1/knowledge-bases/${kbId}/documents`)
      .attach("file", Buffer.from("%PDF-1.7\nHello PDF"), {
        filename: "guide.pdf",
        contentType: "application/pdf",
      });
    expect(pdfRes.status).toBe(201);
    expect(pdfRes.body.data.status).toBe("pending");
    expect(storage.files.size).toBe(1);

    // Spoofed PDF (invalid magic bytes) is rejected
    const spoofRes = await agent
      .post(`/v1/knowledge-bases/${kbId}/documents`)
      .attach("file", Buffer.from("NOT_A_PDF_SCRIPT"), {
        filename: "evil.pdf",
        contentType: "application/pdf",
      });
    expect(spoofRes.status).toBe(400);
    expect(spoofRes.body.error.code).toBe("VALIDATION_ERROR");

    // Manual FAQ create, update (version bump), status check, and delete
    const faqRes = await agent.post(`/v1/knowledge-bases/${kbId}/faqs`).send({
      title: "Refund Policy",
      content: "Customers can request a full refund within 30 days.",
    });
    expect(faqRes.status).toBe(201);
    const docId = faqRes.body.data.id as string;
    expect(faqRes.body.data.version).toBe(1);

    const updateRes = await agent.patch(`/v1/documents/${docId}`).send({
      content: "Customers can request a full refund within 14 days of purchase.",
    });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.version).toBe(2);

    const statusRes = await agent.get(`/v1/documents/${docId}/status`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.version).toBe(2);

    const deleteRes = await agent.delete(`/v1/documents/${docId}`);
    expect(deleteRes.status).toBe(200);

    const afterDelete = await agent.get(`/v1/documents/${docId}/status`);
    expect(afterDelete.status).toBe(404);
  });
});
