import { randomUUID } from "node:crypto";
import { notFoundError } from "../../errors/app-error.js";
import type { ObjectStorageAdapter } from "../../infrastructure/storage/object-storage.js";
import type { KnowledgeBaseStatus } from "../../models/knowledge-base.model.js";
import type {
  AuditLogRepository,
  DocumentRecord,
  DocumentRepository,
  KnowledgeBaseRecord,
  KnowledgeBaseRepository,
  ProjectKnowledgeBaseRecord,
  ProjectKnowledgeBaseRepository,
  ProjectRepository,
} from "../../repositories/types.js";
import { sha256Hex } from "../../security/crypto.js";
import { validateUploadedFile } from "../../security/file-validation.js";
import { assertSafePublicUrl } from "../../security/ssrf-guard.js";
import type { IngestionQueueAdapter } from "../ingestion/ingestion.queue.js";

export interface KnowledgeBaseServiceDeps {
  knowledgeBases: KnowledgeBaseRepository;
  projectKnowledgeBases: ProjectKnowledgeBaseRepository;
  documents: DocumentRepository;
  projects: ProjectRepository;
  storage: ObjectStorageAdapter;
  auditLogs: AuditLogRepository;
  ingestionQueue?: IngestionQueueAdapter;
  defaultEmbeddingModel?: string;
  defaultEmbeddingDimensions?: number;
}

export class KnowledgeBaseService {
  constructor(private readonly deps: KnowledgeBaseServiceDeps) {}

  async createKnowledgeBase(
    organizationId: string,
    actorId: string,
    input: { name: string; description?: string },
    requestId: string,
  ): Promise<KnowledgeBaseRecord> {
    const kb = await this.deps.knowledgeBases.create({
      organizationId,
      name: input.name,
      description: input.description,
      embeddingModel: this.deps.defaultEmbeddingModel,
      embeddingDimensions: this.deps.defaultEmbeddingDimensions,
    });

    await this.deps.auditLogs.record({
      organizationId,
      actorType: "user",
      actorId,
      action: "knowledge_base.created",
      resourceType: "knowledge_base",
      resourceId: kb.id,
      metadata: { name: kb.name },
      requestId,
    });

    return kb;
  }

  async listKnowledgeBases(organizationId: string): Promise<KnowledgeBaseRecord[]> {
    return this.deps.knowledgeBases.listByOrg(organizationId);
  }

  async getKnowledgeBase(
    organizationId: string,
    knowledgeBaseId: string,
  ): Promise<{
    knowledgeBase: KnowledgeBaseRecord;
    connectedProjects: ProjectKnowledgeBaseRecord[];
  }> {
    const kb = await this.deps.knowledgeBases.findByIdInOrg(organizationId, knowledgeBaseId);
    if (!kb) {
      throw notFoundError("Knowledge base not found.");
    }
    const connectedProjects = await this.deps.projectKnowledgeBases.listByKnowledgeBaseInOrg(
      organizationId,
      knowledgeBaseId,
    );
    return { knowledgeBase: kb, connectedProjects };
  }

  async updateKnowledgeBase(
    organizationId: string,
    knowledgeBaseId: string,
    actorId: string,
    input: { name?: string; description?: string; status?: KnowledgeBaseStatus },
    requestId: string,
  ): Promise<KnowledgeBaseRecord> {
    const updated = await this.deps.knowledgeBases.updateByIdInOrg(
      organizationId,
      knowledgeBaseId,
      input,
    );
    if (!updated) {
      throw notFoundError("Knowledge base not found.");
    }

    await this.deps.auditLogs.record({
      organizationId,
      actorType: "user",
      actorId,
      action: "knowledge_base.updated",
      resourceType: "knowledge_base",
      resourceId: updated.id,
      requestId,
    });

    return updated;
  }

  async deleteKnowledgeBase(
    organizationId: string,
    knowledgeBaseId: string,
    actorId: string,
    requestId: string,
  ): Promise<void> {
    const deleted = await this.deps.knowledgeBases.deleteByIdInOrg(organizationId, knowledgeBaseId);
    if (!deleted) {
      throw notFoundError("Knowledge base not found.");
    }

    await this.deps.auditLogs.record({
      organizationId,
      actorType: "user",
      actorId,
      action: "knowledge_base.deleted",
      resourceType: "knowledge_base",
      resourceId: knowledgeBaseId,
      requestId,
    });
  }

  async mapKnowledgeBaseToProject(
    organizationId: string,
    projectId: string,
    knowledgeBaseId: string,
    actorId: string,
    requestId: string,
  ): Promise<ProjectKnowledgeBaseRecord> {
    const [project, kb] = await Promise.all([
      this.deps.projects.findByIdInOrg(organizationId, projectId),
      this.deps.knowledgeBases.findByIdInOrg(organizationId, knowledgeBaseId),
    ]);

    if (!project) {
      throw notFoundError("Project not found.");
    }
    if (!kb) {
      throw notFoundError("Knowledge base not found.");
    }

    const mapping = await this.deps.projectKnowledgeBases.mapKnowledgeBase({
      organizationId,
      projectId,
      knowledgeBaseId,
      enabled: true,
    });

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: "project.knowledge_base_mapped",
      resourceType: "project_knowledge_base",
      resourceId: mapping.id,
      metadata: { knowledgeBaseId },
      requestId,
    });

    return mapping;
  }

  async unmapKnowledgeBaseFromProject(
    organizationId: string,
    projectId: string,
    knowledgeBaseId: string,
    actorId: string,
    requestId: string,
  ): Promise<void> {
    const removed = await this.deps.projectKnowledgeBases.unmapKnowledgeBase(
      organizationId,
      projectId,
      knowledgeBaseId,
    );
    if (!removed) {
      throw notFoundError("Project knowledge-base mapping not found.");
    }

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: "project.knowledge_base_unmapped",
      resourceType: "project_knowledge_base",
      resourceId: `${projectId}:${knowledgeBaseId}`,
      metadata: { knowledgeBaseId },
      requestId,
    });
  }

  async listProjectKnowledgeBases(
    organizationId: string,
    projectId: string,
  ): Promise<ProjectKnowledgeBaseRecord[]> {
    const project = await this.deps.projects.findByIdInOrg(organizationId, projectId);
    if (!project) {
      throw notFoundError("Project not found.");
    }
    return this.deps.projectKnowledgeBases.listByProjectInOrg(organizationId, projectId);
  }

  async uploadFileDocument(
    organizationId: string,
    knowledgeBaseId: string,
    actorId: string,
    file: { originalName: string; mimeType: string; sizeBytes: number; buffer: Buffer },
    title: string | undefined,
    requestId: string,
  ): Promise<DocumentRecord> {
    const kb = await this.deps.knowledgeBases.findByIdInOrg(organizationId, knowledgeBaseId);
    if (!kb) {
      throw notFoundError("Knowledge base not found.");
    }

    const { normalizedExtension } = validateUploadedFile(file);
    const contentHash = sha256Hex(file.buffer.toString("base64"));
    const objectKey = `${organizationId}/${knowledgeBaseId}/${randomUUID()}${normalizedExtension}`;

    await this.deps.storage.putObject({
      key: objectKey,
      body: file.buffer,
      contentType: file.mimeType,
    });

    const doc = await this.deps.documents.create({
      organizationId,
      knowledgeBaseId,
      sourceType: "file",
      title: title?.trim() || file.originalName,
      sourceUri: objectKey,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      contentHash,
      version: 1,
      status: "pending",
    });

    await this.deps.auditLogs.record({
      organizationId,
      actorType: "user",
      actorId,
      action: "document.uploaded",
      resourceType: "document",
      resourceId: doc.id,
      metadata: { knowledgeBaseId, mimeType: file.mimeType, sizeBytes: file.sizeBytes },
      requestId,
    });

    await this.enqueueDocument(doc, requestId);

    return doc;
  }

  async createFaqDocument(
    organizationId: string,
    knowledgeBaseId: string,
    actorId: string,
    input: { title: string; content: string },
    requestId: string,
  ): Promise<DocumentRecord> {
    const kb = await this.deps.knowledgeBases.findByIdInOrg(organizationId, knowledgeBaseId);
    if (!kb) {
      throw notFoundError("Knowledge base not found.");
    }

    const contentHash = sha256Hex(input.content);
    const doc = await this.deps.documents.create({
      organizationId,
      knowledgeBaseId,
      sourceType: "faq",
      title: input.title,
      content: input.content,
      contentHash,
      version: 1,
      status: "pending",
    });

    await this.deps.auditLogs.record({
      organizationId,
      actorType: "user",
      actorId,
      action: "document.faq_created",
      resourceType: "document",
      resourceId: doc.id,
      metadata: { knowledgeBaseId },
      requestId,
    });

    await this.enqueueDocument(doc, requestId);

    return doc;
  }

  async updateFaqDocument(
    organizationId: string,
    documentId: string,
    actorId: string,
    input: { title?: string; content?: string },
    requestId: string,
  ): Promise<DocumentRecord> {
    const existing = await this.deps.documents.findByIdInOrg(organizationId, documentId);
    if (!existing || existing.status === "deleted") {
      throw notFoundError("Document not found.");
    }

    const nextContent = input.content ?? existing.content;
    const nextHash = nextContent !== undefined ? sha256Hex(nextContent) : existing.contentHash;
    const versionBumped =
      nextHash !== existing.contentHash ? existing.version + 1 : existing.version;

    const updated = await this.deps.documents.updateByIdInOrg(organizationId, documentId, {
      title: input.title,
      content: input.content,
      contentHash: nextHash,
      version: versionBumped,
      status: versionBumped > existing.version ? "pending" : existing.status,
    });

    if (!updated) {
      throw notFoundError("Document not found.");
    }

    await this.deps.auditLogs.record({
      organizationId,
      actorType: "user",
      actorId,
      action: "document.updated",
      resourceType: "document",
      resourceId: updated.id,
      metadata: { version: updated.version },
      requestId,
    });

    return updated;
  }

  async listDocuments(organizationId: string, knowledgeBaseId: string): Promise<DocumentRecord[]> {
    const kb = await this.deps.knowledgeBases.findByIdInOrg(organizationId, knowledgeBaseId);
    if (!kb) {
      throw notFoundError("Knowledge base not found.");
    }
    return this.deps.documents.listByKnowledgeBaseInOrg(organizationId, knowledgeBaseId);
  }

  async getDocumentStatus(organizationId: string, documentId: string): Promise<DocumentRecord> {
    const doc = await this.deps.documents.findByIdInOrg(organizationId, documentId);
    if (!doc || doc.status === "deleted") {
      throw notFoundError("Document not found.");
    }
    return doc;
  }

  async deleteDocument(
    organizationId: string,
    documentId: string,
    actorId: string,
    requestId: string,
  ): Promise<void> {
    const deleted = await this.deps.documents.markDeletedInOrg(organizationId, documentId);
    if (!deleted) {
      throw notFoundError("Document not found.");
    }

    if (deleted.sourceUri) {
      await this.deps.storage.deleteObject(deleted.sourceUri);
    }

    await this.deps.auditLogs.record({
      organizationId,
      actorType: "user",
      actorId,
      action: "document.deleted",
      resourceType: "document",
      resourceId: deleted.id,
      requestId,
    });
  }

  async registerWebsiteDocument(
    organizationId: string,
    knowledgeBaseId: string,
    actorId: string,
    input: { url: string; title?: string },
    requestId: string,
  ): Promise<DocumentRecord> {
    const kb = await this.deps.knowledgeBases.findByIdInOrg(organizationId, knowledgeBaseId);
    if (!kb) {
      throw notFoundError("Knowledge base not found.");
    }

    const safeUrl = await assertSafePublicUrl(input.url);
    const normalizedUrl = safeUrl.toString();
    const doc = await this.deps.documents.create({
      organizationId,
      knowledgeBaseId,
      sourceType: "website",
      title: input.title?.trim() || safeUrl.hostname,
      sourceUri: normalizedUrl,
      contentHash: sha256Hex(normalizedUrl),
      version: 1,
      status: "pending",
    });

    await this.deps.auditLogs.record({
      organizationId,
      actorType: "user",
      actorId,
      action: "document.website_registered",
      resourceType: "document",
      resourceId: doc.id,
      metadata: { knowledgeBaseId, url: normalizedUrl },
      requestId,
    });

    await this.enqueueDocument(doc, requestId);
    return doc;
  }

  async syncKnowledgeBase(
    organizationId: string,
    knowledgeBaseId: string,
    actorId: string,
    requestId: string,
  ): Promise<{ enqueuedCount: number }> {
    const kb = await this.deps.knowledgeBases.findByIdInOrg(organizationId, knowledgeBaseId);
    if (!kb) {
      throw notFoundError("Knowledge base not found.");
    }

    const docs = await this.deps.documents.listByKnowledgeBaseInOrg(
      organizationId,
      knowledgeBaseId,
    );
    let enqueuedCount = 0;
    for (const doc of docs) {
      if (doc.status !== "deleted") {
        await this.enqueueDocument(doc, requestId);
        enqueuedCount += 1;
      }
    }

    await this.deps.auditLogs.record({
      organizationId,
      actorType: "user",
      actorId,
      action: "knowledge_base.sync_requested",
      resourceType: "knowledge_base",
      resourceId: knowledgeBaseId,
      metadata: { enqueuedCount },
      requestId,
    });

    return { enqueuedCount };
  }

  private async enqueueDocument(doc: DocumentRecord, requestId: string): Promise<void> {
    if (!this.deps.ingestionQueue) {
      return;
    }
    await this.deps.ingestionQueue.enqueueDocument({
      organizationId: doc.organizationId,
      knowledgeBaseId: doc.knowledgeBaseId,
      documentId: doc.id,
      version: doc.version,
      requestId,
    });
  }
}
