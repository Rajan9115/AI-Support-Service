import { Types } from "mongoose";
import type {
  ExternalIntegrationAuthType,
  ExternalIntegrationMethod,
  WebhookDeliveryStatus,
  WebhookEventType,
} from "@resolveai/shared";
import {
  AgentModel,
  type AgentDocument,
  type AgentTone,
  type HandoverRules,
} from "../models/agent.model.js";
import { ApiKeyModel, type ApiKeyDocument } from "../models/api-key.model.js";
import { AuditLogModel, type AuditLogDocument } from "../models/audit-log.model.js";
import {
  ConversationModel,
  type ConversationChannel,
  type ConversationDocument,
  type ConversationFeedback,
  type ConversationStatus,
} from "../models/conversation.model.js";
import { DocumentChunkModel, type DocumentChunkDocument } from "../models/document-chunk.model.js";
import { DocumentModel, type KnowledgeDocument } from "../models/document.model.js";
import {
  KnowledgeBaseModel,
  type KnowledgeBaseDocument,
  type KnowledgeBaseStatus,
} from "../models/knowledge-base.model.js";
import {
  MessageModel,
  type MessageAiMetadata,
  type MessageCitation,
  type MessageDocument,
  type MessageSenderType,
} from "../models/message.model.js";
import {
  OrganizationMemberModel,
  type OrganizationMemberDocument,
} from "../models/organization-member.model.js";
import { OrganizationModel, type OrganizationDocument } from "../models/organization.model.js";
import {
  ProjectKnowledgeBaseModel,
  type ProjectKnowledgeBaseDocument,
} from "../models/project-knowledge-base.model.js";
import { ProjectModel, type ProjectDocument } from "../models/project.model.js";
import { PromptVersionModel, type PromptVersionDocument } from "../models/prompt-version.model.js";
import { SessionModel, type SessionDocument } from "../models/session.model.js";
import {
  ToolDefinitionModel,
  type ToolDefinitionDocument,
} from "../models/tool-definition.model.js";
import {
  TicketModel,
  type TicketDocument,
  type TicketPriority,
  type TicketStatus,
} from "../models/ticket.model.js";
import { UsageRecordModel, type UsageMetricType } from "../models/usage-record.model.js";
import { UserModel, type UserDocument } from "../models/user.model.js";
import {
  ExternalIntegrationModel,
  type ExternalIntegrationDocument,
} from "../models/external-integration.model.js";
import {
  WebhookDeliveryModel,
  WebhookModel,
  type WebhookDeliveryDocument,
  type WebhookDocument,
} from "../models/webhook.model.js";
import type {
  AgentRecord,
  AgentRepository,
  ApiKeyRecord,
  ApiKeyRepository,
  AuditLogInput,
  AuditLogRecord,
  AuditLogRepository,
  ConversationRecord,
  ConversationRepository,
  DocumentChunkInput,
  DocumentChunkRecord,
  DocumentChunkRepository,
  DocumentRecord,
  DocumentRepository,
  ExternalIntegrationRecord,
  ExternalIntegrationRepository,
  KnowledgeBaseRecord,
  KnowledgeBaseRepository,
  MemberRecord,
  MessageRecord,
  MessageRepository,
  OrganizationRecord,
  OrganizationRepository,
  ProjectKnowledgeBaseRecord,
  ProjectKnowledgeBaseRepository,
  ProjectRecord,
  ProjectRepository,
  PromptVersionRecord,
  PromptVersionRepository,
  SessionRecord,
  SessionRepository,
  TicketRecord,
  TicketRepository,
  ToolDefinitionRecord,
  ToolDefinitionRepository,
  UsageRecordInput,
  UsageRecordRepository,
  UserRecord,
  UserRepository,
  WebhookDeliveryRecord,
  WebhookDeliveryRepository,
  WebhookRecord,
  WebhookRepository,
} from "./types.js";

function omitUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

function toUserRecord(doc: UserDocument): UserRecord {
  return {
    id: doc._id.toString(),
    email: doc.email,
    passwordHash: doc.passwordHash,
    name: doc.name,
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toSessionRecord(doc: SessionDocument): SessionRecord {
  return {
    id: doc._id.toString(),
    userId: doc.userId.toString(),
    tokenHash: doc.tokenHash,
    expiresAt: doc.expiresAt,
    revokedAt: doc.revokedAt,
    createdAt: doc.createdAt,
  };
}

function toOrganizationRecord(doc: OrganizationDocument): OrganizationRecord {
  return {
    id: doc._id.toString(),
    name: doc.name,
    slug: doc.slug,
    plan: doc.plan,
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toMemberRecord(doc: OrganizationMemberDocument): MemberRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    userId: doc.userId.toString(),
    role: doc.role,
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toProjectRecord(doc: ProjectDocument): ProjectRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    name: doc.name,
    slug: doc.slug,
    publicId: doc.publicId,
    allowedOrigins: doc.allowedOrigins,
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toApiKeyRecord(doc: ApiKeyDocument): ApiKeyRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    projectId: doc.projectId.toString(),
    name: doc.name,
    keyPrefix: doc.keyPrefix,
    keyHash: doc.keyHash,
    scopes: doc.scopes,
    lastUsedAt: doc.lastUsedAt,
    expiresAt: doc.expiresAt,
    revokedAt: doc.revokedAt,
    createdByUserId: doc.createdByUserId.toString(),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongooseUserRepository implements UserRepository {
  async findByEmail(email: string): Promise<UserRecord | null> {
    const doc = await UserModel.findOne({ email: email.toLowerCase() });
    return doc ? toUserRecord(doc) : null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    const doc = await UserModel.findById(id);
    return doc ? toUserRecord(doc) : null;
  }

  async create(input: { email: string; passwordHash: string; name: string }): Promise<UserRecord> {
    const doc = await UserModel.create({
      email: input.email.toLowerCase(),
      passwordHash: input.passwordHash,
      name: input.name,
    });
    return toUserRecord(doc);
  }
}

export class MongooseSessionRepository implements SessionRepository {
  async create(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<SessionRecord> {
    const doc = await SessionModel.create(input);
    return toSessionRecord(doc);
  }

  async findById(id: string): Promise<SessionRecord | null> {
    const doc = await SessionModel.findById(id);
    return doc ? toSessionRecord(doc) : null;
  }

  async findByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    const doc = await SessionModel.findOne({ tokenHash });
    return doc ? toSessionRecord(doc) : null;
  }

  async revokeById(id: string): Promise<void> {
    await SessionModel.updateOne({ _id: id }, { $set: { revokedAt: new Date() } });
  }

  async rotateToken(id: string, newTokenHash: string, newExpiresAt: Date): Promise<void> {
    await SessionModel.updateOne(
      { _id: id },
      { $set: { tokenHash: newTokenHash, expiresAt: newExpiresAt } },
    );
  }
}

export class MongooseOrganizationRepository implements OrganizationRepository {
  async create(input: { name: string; slug: string }): Promise<OrganizationRecord> {
    const doc = await OrganizationModel.create({
      name: input.name,
      slug: input.slug.toLowerCase(),
    });
    return toOrganizationRecord(doc);
  }

  async findById(id: string): Promise<OrganizationRecord | null> {
    const doc = await OrganizationModel.findById(id);
    return doc ? toOrganizationRecord(doc) : null;
  }

  async findBySlug(slug: string): Promise<OrganizationRecord | null> {
    const doc = await OrganizationModel.findOne({ slug: slug.toLowerCase() });
    return doc ? toOrganizationRecord(doc) : null;
  }

  async updateById(id: string, input: { name?: string }): Promise<OrganizationRecord | null> {
    const doc = await OrganizationModel.findByIdAndUpdate(
      id,
      { $set: input },
      { new: true, runValidators: true },
    );
    return doc ? toOrganizationRecord(doc) : null;
  }

  async addMember(input: {
    organizationId: string;
    userId: string;
    role: MemberRecord["role"];
    status: MemberRecord["status"];
  }): Promise<MemberRecord> {
    const doc = await OrganizationMemberModel.create(input);
    return toMemberRecord(doc);
  }

  async findMember(organizationId: string, userId: string): Promise<MemberRecord | null> {
    const doc = await OrganizationMemberModel.findOne({ organizationId, userId });
    return doc ? toMemberRecord(doc) : null;
  }

  async listMembersByUser(userId: string): Promise<MemberRecord[]> {
    const docs = await OrganizationMemberModel.find({ userId, status: "active" });
    return docs.map(toMemberRecord);
  }

  async listMembersByOrganization(organizationId: string): Promise<MemberRecord[]> {
    const docs = await OrganizationMemberModel.find({ organizationId });
    return docs.map(toMemberRecord);
  }

  async updateMemberRole(
    organizationId: string,
    memberId: string,
    role: MemberRecord["role"],
  ): Promise<MemberRecord | null> {
    const doc = await OrganizationMemberModel.findOneAndUpdate(
      { _id: memberId, organizationId },
      { $set: { role } },
      { new: true },
    );
    return doc ? toMemberRecord(doc) : null;
  }

  async revokeMember(organizationId: string, memberId: string): Promise<MemberRecord | null> {
    const doc = await OrganizationMemberModel.findOneAndUpdate(
      { _id: memberId, organizationId },
      { $set: { status: "revoked" } },
      { new: true },
    );
    return doc ? toMemberRecord(doc) : null;
  }
}

export class MongooseProjectRepository implements ProjectRepository {
  async create(input: {
    organizationId: string;
    name: string;
    slug: string;
    publicId: string;
    allowedOrigins: string[];
  }): Promise<ProjectRecord> {
    const doc = await ProjectModel.create({
      ...input,
      slug: input.slug.toLowerCase(),
    });
    return toProjectRecord(doc);
  }

  async findByIdInOrg(organizationId: string, projectId: string): Promise<ProjectRecord | null> {
    const doc = await ProjectModel.findOne({ _id: projectId, organizationId });
    return doc ? toProjectRecord(doc) : null;
  }

  async findByPublicId(publicId: string): Promise<ProjectRecord | null> {
    const doc = await ProjectModel.findOne({ publicId });
    return doc ? toProjectRecord(doc) : null;
  }

  async findBySlugInOrg(organizationId: string, slug: string): Promise<ProjectRecord | null> {
    const doc = await ProjectModel.findOne({ organizationId, slug: slug.toLowerCase() });
    return doc ? toProjectRecord(doc) : null;
  }

  async listByOrg(organizationId: string): Promise<ProjectRecord[]> {
    const docs = await ProjectModel.find({ organizationId }).sort({ createdAt: -1 });
    return docs.map(toProjectRecord);
  }

  async updateByIdInOrg(
    organizationId: string,
    projectId: string,
    input: { name?: string; allowedOrigins?: string[]; status?: ProjectRecord["status"] },
  ): Promise<ProjectRecord | null> {
    const doc = await ProjectModel.findOneAndUpdate(
      { _id: projectId, organizationId },
      { $set: input },
      { new: true, runValidators: true },
    );
    return doc ? toProjectRecord(doc) : null;
  }

  async deleteByIdInOrg(organizationId: string, projectId: string): Promise<boolean> {
    const res = await ProjectModel.deleteOne({ _id: projectId, organizationId });
    return res.deletedCount > 0;
  }

  async isOriginAllowed(origin: string): Promise<boolean> {
    const found = await ProjectModel.exists({ status: "active", allowedOrigins: origin });
    return Boolean(found);
  }
}

export class MongooseApiKeyRepository implements ApiKeyRepository {
  async create(input: {
    organizationId: string;
    projectId: string;
    name: string;
    keyPrefix: string;
    keyHash: string;
    scopes: string[];
    expiresAt?: Date;
    createdByUserId: string;
  }): Promise<ApiKeyRecord> {
    const doc = await ApiKeyModel.create(input);
    return toApiKeyRecord(doc);
  }

  async listByProjectInOrg(organizationId: string, projectId: string): Promise<ApiKeyRecord[]> {
    const docs = await ApiKeyModel.find({ organizationId, projectId }).sort({ createdAt: -1 });
    return docs.map(toApiKeyRecord);
  }

  async findByIdInProject(
    organizationId: string,
    projectId: string,
    keyId: string,
  ): Promise<ApiKeyRecord | null> {
    const doc = await ApiKeyModel.findOne({ _id: keyId, organizationId, projectId });
    return doc ? toApiKeyRecord(doc) : null;
  }

  async findActiveByKeyHash(keyHash: string): Promise<ApiKeyRecord | null> {
    const doc = await ApiKeyModel.findOne({
      keyHash,
      revokedAt: { $exists: false },
    });
    return doc ? toApiKeyRecord(doc) : null;
  }

  async revokeByIdInProject(
    organizationId: string,
    projectId: string,
    keyId: string,
  ): Promise<ApiKeyRecord | null> {
    const doc = await ApiKeyModel.findOneAndUpdate(
      { _id: keyId, organizationId, projectId, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } },
      { new: true },
    );
    return doc ? toApiKeyRecord(doc) : null;
  }
}

function toAuditLogRecord(doc: AuditLogDocument): AuditLogRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    projectId: doc.projectId?.toString(),
    actorType: doc.actorType,
    actorId: doc.actorId,
    action: doc.action,
    resourceType: doc.resourceType,
    resourceId: doc.resourceId,
    metadata: doc.metadata,
    requestId: doc.requestId,
    createdAt: doc.createdAt,
  };
}

export class MongooseAuditLogRepository implements AuditLogRepository {
  async record(input: AuditLogInput): Promise<void> {
    await AuditLogModel.create(input);
  }

  async listByOrg(
    organizationId: string,
    filter: {
      projectId?: string;
      action?: string;
      resourceType?: string;
      offset?: number;
      limit?: number;
    } = {},
  ): Promise<AuditLogRecord[]> {
    const query: Record<string, unknown> = { organizationId };
    if (filter.projectId) query.projectId = filter.projectId;
    if (filter.action) query.action = filter.action;
    if (filter.resourceType) query.resourceType = filter.resourceType;

    const docs = await AuditLogModel.find(query)
      .sort({ createdAt: -1 })
      .skip(filter.offset ?? 0)
      .limit(filter.limit ?? 50);
    return docs.map(toAuditLogRecord);
  }

  async deleteOlderThan(organizationId: string, cutoffDate: Date): Promise<number> {
    const res = await AuditLogModel.deleteMany({
      organizationId,
      createdAt: { $lt: cutoffDate },
    });
    return res.deletedCount ?? 0;
  }
}

function toKnowledgeBaseRecord(doc: KnowledgeBaseDocument): KnowledgeBaseRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    name: doc.name,
    description: doc.description,
    embeddingModel: doc.embeddingModel,
    embeddingDimensions: doc.embeddingDimensions,
    indexVersion: doc.indexVersion,
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toProjectKnowledgeBaseRecord(
  doc: ProjectKnowledgeBaseDocument,
): ProjectKnowledgeBaseRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    projectId: doc.projectId.toString(),
    knowledgeBaseId: doc.knowledgeBaseId.toString(),
    enabled: doc.enabled,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toDocumentRecord(doc: KnowledgeDocument): DocumentRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    knowledgeBaseId: doc.knowledgeBaseId.toString(),
    sourceType: doc.sourceType,
    title: doc.title,
    sourceUri: doc.sourceUri,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    content: doc.content,
    contentHash: doc.contentHash,
    version: doc.version,
    status: doc.status,
    errorCode: doc.errorCode,
    errorMessage: doc.errorMessage,
    chunkCount: doc.chunkCount,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongooseKnowledgeBaseRepository implements KnowledgeBaseRepository {
  async create(input: {
    organizationId: string;
    name: string;
    description?: string;
    embeddingModel?: string;
    embeddingDimensions?: number;
  }): Promise<KnowledgeBaseRecord> {
    const doc = await KnowledgeBaseModel.create(omitUndefined(input));
    return toKnowledgeBaseRecord(doc);
  }

  async listByOrg(organizationId: string): Promise<KnowledgeBaseRecord[]> {
    const docs = await KnowledgeBaseModel.find({ organizationId }).sort({ createdAt: -1 });
    return docs.map(toKnowledgeBaseRecord);
  }

  async findByIdInOrg(
    organizationId: string,
    knowledgeBaseId: string,
  ): Promise<KnowledgeBaseRecord | null> {
    const doc = await KnowledgeBaseModel.findOne({ _id: knowledgeBaseId, organizationId });
    return doc ? toKnowledgeBaseRecord(doc) : null;
  }

  async updateByIdInOrg(
    organizationId: string,
    knowledgeBaseId: string,
    input: { name?: string; description?: string; status?: KnowledgeBaseStatus },
  ): Promise<KnowledgeBaseRecord | null> {
    const doc = await KnowledgeBaseModel.findOneAndUpdate(
      { _id: knowledgeBaseId, organizationId },
      { $set: input },
      { new: true, runValidators: true },
    );
    return doc ? toKnowledgeBaseRecord(doc) : null;
  }

  async deleteByIdInOrg(organizationId: string, knowledgeBaseId: string): Promise<boolean> {
    const res = await KnowledgeBaseModel.deleteOne({ _id: knowledgeBaseId, organizationId });
    return res.deletedCount > 0;
  }
}

export class MongooseProjectKnowledgeBaseRepository implements ProjectKnowledgeBaseRepository {
  async mapKnowledgeBase(input: {
    organizationId: string;
    projectId: string;
    knowledgeBaseId: string;
    enabled?: boolean;
  }): Promise<ProjectKnowledgeBaseRecord> {
    const doc = await ProjectKnowledgeBaseModel.findOneAndUpdate(
      { projectId: input.projectId, knowledgeBaseId: input.knowledgeBaseId },
      {
        $set: {
          organizationId: input.organizationId,
          enabled: input.enabled ?? true,
        },
      },
      { upsert: true, new: true },
    );
    return toProjectKnowledgeBaseRecord(doc);
  }

  async unmapKnowledgeBase(
    organizationId: string,
    projectId: string,
    knowledgeBaseId: string,
  ): Promise<boolean> {
    const res = await ProjectKnowledgeBaseModel.deleteOne({
      organizationId,
      projectId,
      knowledgeBaseId,
    });
    return res.deletedCount > 0;
  }

  async listByProjectInOrg(
    organizationId: string,
    projectId: string,
  ): Promise<ProjectKnowledgeBaseRecord[]> {
    const docs = await ProjectKnowledgeBaseModel.find({ organizationId, projectId });
    return docs.map(toProjectKnowledgeBaseRecord);
  }

  async listByKnowledgeBaseInOrg(
    organizationId: string,
    knowledgeBaseId: string,
  ): Promise<ProjectKnowledgeBaseRecord[]> {
    const docs = await ProjectKnowledgeBaseModel.find({ organizationId, knowledgeBaseId });
    return docs.map(toProjectKnowledgeBaseRecord);
  }
}

export class MongooseDocumentRepository implements DocumentRepository {
  async create(input: {
    organizationId: string;
    knowledgeBaseId: string;
    sourceType: DocumentRecord["sourceType"];
    title: string;
    sourceUri?: string;
    mimeType?: string;
    sizeBytes?: number;
    content?: string;
    contentHash: string;
    version?: number;
    status?: DocumentRecord["status"];
  }): Promise<DocumentRecord> {
    const doc = await DocumentModel.create(input);
    return toDocumentRecord(doc);
  }

  async listByKnowledgeBaseInOrg(
    organizationId: string,
    knowledgeBaseId: string,
  ): Promise<DocumentRecord[]> {
    const docs = await DocumentModel.find({
      organizationId,
      knowledgeBaseId,
      status: { $ne: "deleted" },
    }).sort({ updatedAt: -1 });
    return docs.map(toDocumentRecord);
  }

  async listByOrg(organizationId: string): Promise<DocumentRecord[]> {
    const docs = await DocumentModel.find({
      organizationId,
      status: { $ne: "deleted" },
    }).sort({ updatedAt: -1 });
    return docs.map(toDocumentRecord);
  }

  async findByIdInOrg(organizationId: string, documentId: string): Promise<DocumentRecord | null> {
    const doc = await DocumentModel.findOne({ _id: documentId, organizationId });
    return doc ? toDocumentRecord(doc) : null;
  }

  async updateByIdInOrg(
    organizationId: string,
    documentId: string,
    input: {
      title?: string;
      content?: string;
      contentHash?: string;
      version?: number;
      status?: DocumentRecord["status"];
      errorCode?: string;
      errorMessage?: string;
      chunkCount?: number;
    },
  ): Promise<DocumentRecord | null> {
    const doc = await DocumentModel.findOneAndUpdate(
      { _id: documentId, organizationId },
      { $set: input },
      { new: true, runValidators: true },
    );
    return doc ? toDocumentRecord(doc) : null;
  }

  async markDeletedInOrg(
    organizationId: string,
    documentId: string,
  ): Promise<DocumentRecord | null> {
    const doc = await DocumentModel.findOneAndUpdate(
      { _id: documentId, organizationId, status: { $ne: "deleted" } },
      { $set: { status: "deleted" } },
      { new: true },
    );
    return doc ? toDocumentRecord(doc) : null;
  }
}

function toDocumentChunkRecord(doc: DocumentChunkDocument): DocumentChunkRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    knowledgeBaseId: doc.knowledgeBaseId.toString(),
    documentId: doc.documentId.toString(),
    version: doc.version,
    chunkIndex: doc.chunkIndex,
    content: doc.content,
    tokenCount: doc.tokenCount,
    embedding: doc.embedding,
    embeddingModel: doc.embeddingModel,
    metadata: doc.metadata,
    createdAt: doc.createdAt,
  };
}

export class MongooseDocumentChunkRepository implements DocumentChunkRepository {
  async replaceChunksForDocumentVersion(
    organizationId: string,
    documentId: string,
    version: number,
    chunks: DocumentChunkInput[],
  ): Promise<DocumentChunkRecord[]> {
    await DocumentChunkModel.deleteMany({ organizationId, documentId, version });
    if (chunks.length === 0) {
      return [];
    }
    const inserted = await DocumentChunkModel.insertMany(chunks);
    return inserted.map((doc) => toDocumentChunkRecord(doc as unknown as DocumentChunkDocument));
  }

  async listByDocumentInOrg(
    organizationId: string,
    documentId: string,
  ): Promise<DocumentChunkRecord[]> {
    const docs = await DocumentChunkModel.find({ organizationId, documentId }).sort({
      chunkIndex: 1,
    });
    return docs.map(toDocumentChunkRecord);
  }

  async deleteByDocumentInOrg(organizationId: string, documentId: string): Promise<void> {
    await DocumentChunkModel.deleteMany({ organizationId, documentId });
  }
}

function toAgentRecord(doc: AgentDocument): AgentRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    projectId: doc.projectId.toString(),
    name: doc.name,
    activePromptVersionId: doc.activePromptVersionId?.toString(),
    modelName: doc.modelName,
    temperature: doc.temperature,
    maxTokens: doc.maxTokens,
    ragTopK: doc.ragTopK,
    ragMinScore: doc.ragMinScore,
    tone: doc.tone,
    language: doc.language,
    enabledTools: doc.enabledTools,
    handoverRules: doc.handoverRules,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toPromptVersionRecord(doc: PromptVersionDocument): PromptVersionRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    projectId: doc.projectId.toString(),
    agentId: doc.agentId.toString(),
    version: doc.version,
    systemPrompt: doc.systemPrompt,
    createdByUserId: doc.createdByUserId.toString(),
    createdAt: doc.createdAt,
  };
}

function toToolDefinitionRecord(doc: ToolDefinitionDocument): ToolDefinitionRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    projectId: doc.projectId.toString(),
    name: doc.name,
    description: doc.description,
    enabled: doc.enabled,
    requiresApproval: doc.requiresApproval,
    timeoutMs: doc.timeoutMs,
    allowedEndpoint: doc.allowedEndpoint,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongooseAgentRepository implements AgentRepository {
  async findByProjectInOrg(organizationId: string, projectId: string): Promise<AgentRecord | null> {
    const doc = await AgentModel.findOne({ organizationId, projectId });
    return doc ? toAgentRecord(doc) : null;
  }

  async upsertForProject(input: {
    organizationId: string;
    projectId: string;
    name: string;
    modelName?: string;
    temperature?: number;
    maxTokens?: number;
    ragTopK?: number;
    ragMinScore?: number;
    tone?: AgentTone;
    language?: string;
    enabledTools?: string[];
    handoverRules?: HandoverRules;
    activePromptVersionId?: string;
  }): Promise<AgentRecord> {
    const doc = await AgentModel.findOneAndUpdate(
      { organizationId: input.organizationId, projectId: input.projectId },
      { $set: omitUndefined(input) },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
    return toAgentRecord(doc);
  }

  async setActivePromptVersion(
    organizationId: string,
    agentId: string,
    promptVersionId: string,
  ): Promise<AgentRecord | null> {
    const doc = await AgentModel.findOneAndUpdate(
      { _id: agentId, organizationId },
      { $set: { activePromptVersionId: promptVersionId } },
      { new: true },
    );
    return doc ? toAgentRecord(doc) : null;
  }
}

export class MongoosePromptVersionRepository implements PromptVersionRepository {
  async create(input: {
    organizationId: string;
    projectId: string;
    agentId: string;
    version: number;
    systemPrompt: string;
    createdByUserId: string;
  }): Promise<PromptVersionRecord> {
    const doc = await PromptVersionModel.create(input);
    return toPromptVersionRecord(doc);
  }

  async listByAgentInOrg(organizationId: string, agentId: string): Promise<PromptVersionRecord[]> {
    const docs = await PromptVersionModel.find({ organizationId, agentId }).sort({ version: -1 });
    return docs.map(toPromptVersionRecord);
  }

  async findByIdInOrg(
    organizationId: string,
    promptVersionId: string,
  ): Promise<PromptVersionRecord | null> {
    const doc = await PromptVersionModel.findOne({ _id: promptVersionId, organizationId });
    return doc ? toPromptVersionRecord(doc) : null;
  }
}

export class MongooseToolDefinitionRepository implements ToolDefinitionRepository {
  async upsert(input: {
    organizationId: string;
    projectId: string;
    name: string;
    description: string;
    enabled?: boolean;
    requiresApproval?: boolean;
    timeoutMs?: number;
    allowedEndpoint?: string;
  }): Promise<ToolDefinitionRecord> {
    const doc = await ToolDefinitionModel.findOneAndUpdate(
      { organizationId: input.organizationId, projectId: input.projectId, name: input.name },
      { $set: input },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
    return toToolDefinitionRecord(doc);
  }

  async listByProjectInOrg(
    organizationId: string,
    projectId: string,
  ): Promise<ToolDefinitionRecord[]> {
    const docs = await ToolDefinitionModel.find({ organizationId, projectId }).sort({ name: 1 });
    return docs.map(toToolDefinitionRecord);
  }

  async findByNameInProject(
    organizationId: string,
    projectId: string,
    name: string,
  ): Promise<ToolDefinitionRecord | null> {
    const doc = await ToolDefinitionModel.findOne({ organizationId, projectId, name });
    return doc ? toToolDefinitionRecord(doc) : null;
  }
}

function toConversationRecord(doc: ConversationDocument): ConversationRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    projectId: doc.projectId.toString(),
    endUserId: doc.endUserId,
    channel: doc.channel,
    status: doc.status,
    handoverReason: doc.handoverReason,
    assignedUserId: doc.assignedUserId?.toString(),
    feedback: doc.feedback,
    lastMessageAt: doc.lastMessageAt,
    endedAt: doc.endedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toMessageRecord(doc: MessageDocument): MessageRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    projectId: doc.projectId.toString(),
    conversationId: doc.conversationId.toString(),
    senderType: doc.senderType,
    senderId: doc.senderId,
    content: doc.content,
    citations: doc.citations ?? [],
    aiMetadata: doc.aiMetadata,
    idempotencyKey: doc.idempotencyKey,
    replyToMessageId: doc.replyToMessageId?.toString(),
    createdAt: doc.createdAt,
  };
}

export class MongooseConversationRepository implements ConversationRepository {
  async create(input: {
    organizationId: string;
    projectId: string;
    endUserId?: string;
    channel: ConversationChannel;
  }): Promise<ConversationRecord> {
    const doc = await ConversationModel.create(input);
    return toConversationRecord(doc);
  }

  async findByIdInProject(
    organizationId: string,
    projectId: string,
    conversationId: string,
  ): Promise<ConversationRecord | null> {
    const doc = await ConversationModel.findOne({ _id: conversationId, organizationId, projectId });
    return doc ? toConversationRecord(doc) : null;
  }

  async findByIdInOrg(
    organizationId: string,
    conversationId: string,
  ): Promise<ConversationRecord | null> {
    const doc = await ConversationModel.findOne({ _id: conversationId, organizationId });
    return doc ? toConversationRecord(doc) : null;
  }

  async listByOrg(
    organizationId: string,
    filter: {
      projectId?: string;
      status?: ConversationStatus;
      offset?: number;
      limit?: number;
    } = {},
  ): Promise<ConversationRecord[]> {
    const query: Record<string, unknown> = { organizationId };
    if (filter.projectId) query.projectId = filter.projectId;
    if (filter.status) query.status = filter.status;

    const docs = await ConversationModel.find(query)
      .sort({ updatedAt: -1 })
      .skip(filter.offset ?? 0)
      .limit(filter.limit ?? 50);
    return docs.map(toConversationRecord);
  }

  async updateByIdInProject(
    organizationId: string,
    projectId: string,
    conversationId: string,
    input: {
      status?: ConversationStatus;
      handoverReason?: string;
      assignedUserId?: string;
      feedback?: ConversationFeedback;
      lastMessageAt?: Date;
      endedAt?: Date;
    },
  ): Promise<ConversationRecord | null> {
    const doc = await ConversationModel.findOneAndUpdate(
      { _id: conversationId, organizationId, projectId },
      { $set: input },
      { new: true, runValidators: true },
    );
    return doc ? toConversationRecord(doc) : null;
  }
}

export class MongooseMessageRepository implements MessageRepository {
  async create(input: {
    organizationId: string;
    projectId: string;
    conversationId: string;
    senderType: MessageSenderType;
    senderId?: string;
    content: string;
    citations?: MessageCitation[];
    aiMetadata?: MessageAiMetadata;
    idempotencyKey?: string;
    replyToMessageId?: string;
  }): Promise<MessageRecord> {
    const doc = await MessageModel.create(input);
    return toMessageRecord(doc);
  }

  async listByConversationInProject(
    organizationId: string,
    projectId: string,
    conversationId: string,
    limit: number = 100,
  ): Promise<MessageRecord[]> {
    const docs = await MessageModel.find({ organizationId, projectId, conversationId })
      .sort({ createdAt: 1 })
      .limit(limit);
    return docs.map(toMessageRecord);
  }

  async findByIdempotencyKey(
    organizationId: string,
    projectId: string,
    conversationId: string,
    idempotencyKey: string,
  ): Promise<MessageRecord | null> {
    const doc = await MessageModel.findOne({
      organizationId,
      projectId,
      conversationId,
      idempotencyKey,
    });
    return doc ? toMessageRecord(doc) : null;
  }

  async findReplyToMessage(
    organizationId: string,
    projectId: string,
    conversationId: string,
    replyToMessageId: string,
  ): Promise<MessageRecord | null> {
    const doc = await MessageModel.findOne({
      organizationId,
      projectId,
      conversationId,
      replyToMessageId,
    });
    return doc ? toMessageRecord(doc) : null;
  }
}

export class MongooseUsageRecordRepository implements UsageRecordRepository {
  async recordIdempotent(input: UsageRecordInput): Promise<void> {
    await UsageRecordModel.updateOne(
      {
        organizationId: input.organizationId,
        metricType: input.metricType,
        idempotencyKey: input.idempotencyKey,
      },
      { $setOnInsert: input },
      { upsert: true },
    );
  }

  async listByOrg(organizationId: string, limit: number = 100): Promise<UsageRecordInput[]> {
    const docs = await UsageRecordModel.find({ organizationId })
      .sort({ createdAt: -1 })
      .limit(limit);
    return docs.map((d) => ({
      organizationId: d.organizationId.toString(),
      projectId: d.projectId?.toString(),
      metricType: d.metricType,
      quantity: d.quantity,
      idempotencyKey: d.idempotencyKey,
    }));
  }

  async aggregateByOrg(
    organizationId: string,
    filter: { since?: Date; projectId?: string } = {},
  ): Promise<Record<UsageMetricType, number>> {
    const totals: Record<UsageMetricType, number> = {
      runtime_message: 0,
      ai_input_tokens: 0,
      ai_output_tokens: 0,
      ingestion_chunks: 0,
      tool_execution: 0,
    };

    const match: Record<string, unknown> = {
      organizationId: Types.ObjectId.isValid(organizationId)
        ? new Types.ObjectId(organizationId)
        : organizationId,
    };
    if (filter.projectId) {
      match.projectId = Types.ObjectId.isValid(filter.projectId)
        ? new Types.ObjectId(filter.projectId)
        : filter.projectId;
    }
    if (filter.since) {
      match.createdAt = { $gte: filter.since };
    }

    const grouped = await UsageRecordModel.aggregate<{ _id: UsageMetricType; total: number }>([
      { $match: match },
      { $group: { _id: "$metricType", total: { $sum: "$quantity" } } },
    ]);

    for (const row of grouped) {
      if (row._id in totals) {
        totals[row._id] = row.total;
      }
    }

    return totals;
  }
}

function toTicketRecord(doc: TicketDocument): TicketRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    projectId: doc.projectId.toString(),
    conversationId: doc.conversationId.toString(),
    title: doc.title,
    status: doc.status,
    priority: doc.priority,
    assignedUserId: doc.assignedUserId?.toString(),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongooseTicketRepository implements TicketRepository {
  async create(input: {
    organizationId: string;
    projectId: string;
    conversationId: string;
    title: string;
    priority?: TicketPriority;
    assignedUserId?: string;
  }): Promise<TicketRecord> {
    const doc = await TicketModel.create(input);
    return toTicketRecord(doc);
  }

  async findByIdInOrg(organizationId: string, ticketId: string): Promise<TicketRecord | null> {
    const doc = await TicketModel.findOne({ _id: ticketId, organizationId });
    return doc ? toTicketRecord(doc) : null;
  }

  async listByOrg(
    organizationId: string,
    filter: {
      projectId?: string;
      status?: TicketStatus;
      priority?: TicketPriority;
      offset?: number;
      limit?: number;
    } = {},
  ): Promise<TicketRecord[]> {
    const query: Record<string, unknown> = { organizationId };
    if (filter.projectId) query.projectId = filter.projectId;
    if (filter.status) query.status = filter.status;
    if (filter.priority) query.priority = filter.priority;

    const docs = await TicketModel.find(query)
      .sort({ updatedAt: -1 })
      .skip(filter.offset ?? 0)
      .limit(filter.limit ?? 50);
    return docs.map(toTicketRecord);
  }

  async updateByIdInOrg(
    organizationId: string,
    ticketId: string,
    input: {
      title?: string;
      status?: TicketStatus;
      priority?: TicketPriority;
      assignedUserId?: string;
    },
  ): Promise<TicketRecord | null> {
    const doc = await TicketModel.findOneAndUpdate(
      { _id: ticketId, organizationId },
      { $set: input },
      { new: true, runValidators: true },
    );
    return doc ? toTicketRecord(doc) : null;
  }
}

function toWebhookRecord(doc: WebhookDocument): WebhookRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    projectId: doc.projectId.toString(),
    url: doc.url,
    description: doc.description,
    events: doc.events,
    secretPrefix: doc.secretPrefix,
    secretHash: doc.secretHash,
    encryptedSecret: doc.encryptedSecret,
    enabled: doc.enabled,
    createdByUserId: doc.createdByUserId.toString(),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongooseWebhookRepository implements WebhookRepository {
  async create(input: {
    organizationId: string;
    projectId: string;
    url: string;
    description?: string;
    events: WebhookEventType[];
    secretPrefix: string;
    secretHash: string;
    encryptedSecret: string;
    enabled?: boolean;
    createdByUserId: string;
  }): Promise<WebhookRecord> {
    const doc = await WebhookModel.create(input);
    return toWebhookRecord(doc);
  }

  async findByIdInProject(
    organizationId: string,
    projectId: string,
    webhookId: string,
  ): Promise<WebhookRecord | null> {
    const doc = await WebhookModel.findOne({ _id: webhookId, organizationId, projectId });
    return doc ? toWebhookRecord(doc) : null;
  }

  async listByProjectInOrg(organizationId: string, projectId: string): Promise<WebhookRecord[]> {
    const docs = await WebhookModel.find({ organizationId, projectId }).sort({ createdAt: -1 });
    return docs.map(toWebhookRecord);
  }

  async listEnabledForEvent(
    organizationId: string,
    projectId: string,
    eventType: WebhookEventType,
  ): Promise<WebhookRecord[]> {
    const docs = await WebhookModel.find({
      organizationId,
      projectId,
      enabled: true,
      events: eventType,
    });
    return docs.map(toWebhookRecord);
  }

  async updateByIdInProject(
    organizationId: string,
    projectId: string,
    webhookId: string,
    input: {
      url?: string;
      description?: string;
      events?: WebhookEventType[];
      enabled?: boolean;
      secretPrefix?: string;
      secretHash?: string;
      encryptedSecret?: string;
    },
  ): Promise<WebhookRecord | null> {
    const doc = await WebhookModel.findOneAndUpdate(
      { _id: webhookId, organizationId, projectId },
      { $set: input },
      { new: true, runValidators: true },
    );
    return doc ? toWebhookRecord(doc) : null;
  }

  async deleteByIdInProject(
    organizationId: string,
    projectId: string,
    webhookId: string,
  ): Promise<boolean> {
    const res = await WebhookModel.deleteOne({ _id: webhookId, organizationId, projectId });
    return res.deletedCount > 0;
  }
}

function toWebhookDeliveryRecord(doc: WebhookDeliveryDocument): WebhookDeliveryRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    projectId: doc.projectId.toString(),
    webhookId: doc.webhookId.toString(),
    eventId: doc.eventId,
    eventType: doc.eventType,
    payload: doc.payload,
    status: doc.status,
    attemptCount: doc.attemptCount,
    maxAttempts: doc.maxAttempts,
    nextAttemptAt: doc.nextAttemptAt,
    lastHttpStatus: doc.lastHttpStatus,
    lastError: doc.lastError,
    responseSnippet: doc.responseSnippet,
    deliveredAt: doc.deliveredAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongooseWebhookDeliveryRepository implements WebhookDeliveryRepository {
  async createIdempotent(input: {
    organizationId: string;
    projectId: string;
    webhookId: string;
    eventId: string;
    eventType: WebhookEventType;
    payload: Record<string, unknown>;
    maxAttempts?: number;
  }): Promise<{ record: WebhookDeliveryRecord; created: boolean }> {
    const existing = await WebhookDeliveryModel.findOne({
      webhookId: input.webhookId,
      eventId: input.eventId,
    });
    if (existing) {
      return { record: toWebhookDeliveryRecord(existing), created: false };
    }
    const doc = await WebhookDeliveryModel.create({
      ...input,
      status: "pending",
      attemptCount: 0,
      maxAttempts: input.maxAttempts ?? 4,
    });
    return { record: toWebhookDeliveryRecord(doc), created: true };
  }

  async findByIdInOrg(
    organizationId: string,
    deliveryId: string,
  ): Promise<WebhookDeliveryRecord | null> {
    const doc = await WebhookDeliveryModel.findOne({ _id: deliveryId, organizationId });
    return doc ? toWebhookDeliveryRecord(doc) : null;
  }

  async listByWebhookInProject(
    organizationId: string,
    projectId: string,
    webhookId: string,
    limit: number = 50,
  ): Promise<WebhookDeliveryRecord[]> {
    const docs = await WebhookDeliveryModel.find({ organizationId, projectId, webhookId })
      .sort({ createdAt: -1 })
      .limit(limit);
    return docs.map(toWebhookDeliveryRecord);
  }

  async updateDeliveryOutcome(
    organizationId: string,
    deliveryId: string,
    input: {
      status: WebhookDeliveryStatus;
      attemptCount: number;
      nextAttemptAt?: Date;
      lastHttpStatus?: number;
      lastError?: string;
      responseSnippet?: string;
      deliveredAt?: Date;
    },
  ): Promise<WebhookDeliveryRecord | null> {
    const doc = await WebhookDeliveryModel.findOneAndUpdate(
      { _id: deliveryId, organizationId },
      { $set: input },
      { new: true, runValidators: true },
    );
    return doc ? toWebhookDeliveryRecord(doc) : null;
  }
}

function toExternalIntegrationRecord(doc: ExternalIntegrationDocument): ExternalIntegrationRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    projectId: doc.projectId.toString(),
    name: doc.name,
    description: doc.description,
    baseUrl: doc.baseUrl,
    allowedPaths: doc.allowedPaths,
    method: doc.method,
    timeoutMs: doc.timeoutMs,
    maxResponseBytes: doc.maxResponseBytes,
    authType: doc.authType,
    authHeaderName: doc.authHeaderName,
    encryptedSecret: doc.encryptedSecret,
    secretHint: doc.secretHint,
    enabled: doc.enabled,
    requiresApproval: doc.requiresApproval,
    createdByUserId: doc.createdByUserId.toString(),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongooseExternalIntegrationRepository implements ExternalIntegrationRepository {
  async create(input: {
    organizationId: string;
    projectId: string;
    name: string;
    description: string;
    baseUrl: string;
    allowedPaths: string[];
    method: ExternalIntegrationMethod;
    timeoutMs: number;
    maxResponseBytes: number;
    authType: ExternalIntegrationAuthType;
    authHeaderName?: string;
    encryptedSecret?: string;
    secretHint?: string;
    enabled?: boolean;
    requiresApproval?: boolean;
    createdByUserId: string;
  }): Promise<ExternalIntegrationRecord> {
    const doc = await ExternalIntegrationModel.create(input);
    return toExternalIntegrationRecord(doc);
  }

  async findByIdInProject(
    organizationId: string,
    projectId: string,
    integrationId: string,
  ): Promise<ExternalIntegrationRecord | null> {
    const doc = await ExternalIntegrationModel.findOne({
      _id: integrationId,
      organizationId,
      projectId,
    });
    return doc ? toExternalIntegrationRecord(doc) : null;
  }

  async findByNameInProject(
    organizationId: string,
    projectId: string,
    name: string,
  ): Promise<ExternalIntegrationRecord | null> {
    const doc = await ExternalIntegrationModel.findOne({ organizationId, projectId, name });
    return doc ? toExternalIntegrationRecord(doc) : null;
  }

  async listByProjectInOrg(
    organizationId: string,
    projectId: string,
  ): Promise<ExternalIntegrationRecord[]> {
    const docs = await ExternalIntegrationModel.find({ organizationId, projectId }).sort({
      createdAt: -1,
    });
    return docs.map(toExternalIntegrationRecord);
  }

  async updateByIdInProject(
    organizationId: string,
    projectId: string,
    integrationId: string,
    input: {
      name?: string;
      description?: string;
      baseUrl?: string;
      allowedPaths?: string[];
      method?: ExternalIntegrationMethod;
      timeoutMs?: number;
      maxResponseBytes?: number;
      authType?: ExternalIntegrationAuthType;
      authHeaderName?: string;
      encryptedSecret?: string;
      secretHint?: string;
      enabled?: boolean;
      requiresApproval?: boolean;
    },
  ): Promise<ExternalIntegrationRecord | null> {
    const doc = await ExternalIntegrationModel.findOneAndUpdate(
      { _id: integrationId, organizationId, projectId },
      { $set: input },
      { new: true, runValidators: true },
    );
    return doc ? toExternalIntegrationRecord(doc) : null;
  }

  async deleteByIdInProject(
    organizationId: string,
    projectId: string,
    integrationId: string,
  ): Promise<boolean> {
    const res = await ExternalIntegrationModel.deleteOne({
      _id: integrationId,
      organizationId,
      projectId,
    });
    return res.deletedCount > 0;
  }
}
