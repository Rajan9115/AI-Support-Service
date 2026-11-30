import type {
  ExternalIntegrationAuthType,
  ExternalIntegrationMethod,
  WebhookDeliveryStatus,
  WebhookEventType,
} from "@resolveai/shared";
import type { AgentTone, HandoverRules } from "../models/agent.model.js";
import type { AuditActorType } from "../models/audit-log.model.js";
import type {
  ConversationChannel,
  ConversationFeedback,
  ConversationStatus,
} from "../models/conversation.model.js";
import type { ChunkMetadata } from "../models/document-chunk.model.js";
import type { DocumentLifecycleStatus, DocumentSourceType } from "../models/document.model.js";
import type { KnowledgeBaseStatus } from "../models/knowledge-base.model.js";
import type { MemberRole, MemberStatus } from "../models/organization-member.model.js";
import type {
  MessageAiMetadata,
  MessageCitation,
  MessageSenderType,
} from "../models/message.model.js";
import type { OrganizationPlan, OrganizationStatus } from "../models/organization.model.js";
import type { ProjectStatus } from "../models/project.model.js";
import type { TicketPriority, TicketStatus } from "../models/ticket.model.js";
import type { UsageMetricType } from "../models/usage-record.model.js";
import type { UserStatus } from "../models/user.model.js";

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt?: Date;
  createdAt: Date;
}

export interface OrganizationRecord {
  id: string;
  name: string;
  slug: string;
  plan: OrganizationPlan;
  status: OrganizationStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface MemberRecord {
  id: string;
  organizationId: string;
  userId: string;
  role: MemberRole;
  status: MemberStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectRecord {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  publicId: string;
  allowedOrigins: string[];
  status: ProjectStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface ApiKeyRecord {
  id: string;
  organizationId: string;
  projectId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  scopes: string[];
  lastUsedAt?: Date;
  expiresAt?: Date;
  revokedAt?: Date;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuditLogInput {
  organizationId: string;
  projectId?: string;
  actorType: AuditActorType;
  actorId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata?: Record<string, unknown>;
  requestId: string;
}

export interface AuditLogRecord extends AuditLogInput {
  id: string;
  createdAt: Date;
}

export interface UserRepository {
  findByEmail(email: string): Promise<UserRecord | null>;
  findById(id: string): Promise<UserRecord | null>;
  create(input: { email: string; passwordHash: string; name: string }): Promise<UserRecord>;
}

export interface SessionRepository {
  create(input: { userId: string; tokenHash: string; expiresAt: Date }): Promise<SessionRecord>;
  findById(id: string): Promise<SessionRecord | null>;
  findByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  revokeById(id: string): Promise<void>;
  rotateToken(id: string, newTokenHash: string, newExpiresAt: Date): Promise<void>;
}

export interface OrganizationRepository {
  create(input: { name: string; slug: string }): Promise<OrganizationRecord>;
  findById(id: string): Promise<OrganizationRecord | null>;
  findBySlug(slug: string): Promise<OrganizationRecord | null>;
  updateById(id: string, input: { name?: string }): Promise<OrganizationRecord | null>;
  addMember(input: {
    organizationId: string;
    userId: string;
    role: MemberRole;
    status: MemberStatus;
  }): Promise<MemberRecord>;
  findMember(organizationId: string, userId: string): Promise<MemberRecord | null>;
  listMembersByUser(userId: string): Promise<MemberRecord[]>;
  listMembersByOrganization(organizationId: string): Promise<MemberRecord[]>;
  updateMemberRole(
    organizationId: string,
    memberId: string,
    role: MemberRole,
  ): Promise<MemberRecord | null>;
  revokeMember(organizationId: string, memberId: string): Promise<MemberRecord | null>;
}

export interface ProjectRepository {
  create(input: {
    organizationId: string;
    name: string;
    slug: string;
    publicId: string;
    allowedOrigins: string[];
  }): Promise<ProjectRecord>;
  findByIdInOrg(organizationId: string, projectId: string): Promise<ProjectRecord | null>;
  findByPublicId(publicId: string): Promise<ProjectRecord | null>;
  findBySlugInOrg(organizationId: string, slug: string): Promise<ProjectRecord | null>;
  listByOrg(organizationId: string): Promise<ProjectRecord[]>;
  updateByIdInOrg(
    organizationId: string,
    projectId: string,
    input: { name?: string; allowedOrigins?: string[]; status?: ProjectStatus },
  ): Promise<ProjectRecord | null>;
  deleteByIdInOrg(organizationId: string, projectId: string): Promise<boolean>;
  isOriginAllowed?(origin: string): Promise<boolean>;
}

export interface ApiKeyRepository {
  create(input: {
    organizationId: string;
    projectId: string;
    name: string;
    keyPrefix: string;
    keyHash: string;
    scopes: string[];
    expiresAt?: Date;
    createdByUserId: string;
  }): Promise<ApiKeyRecord>;
  listByProjectInOrg(organizationId: string, projectId: string): Promise<ApiKeyRecord[]>;
  findByIdInProject(
    organizationId: string,
    projectId: string,
    keyId: string,
  ): Promise<ApiKeyRecord | null>;
  findActiveByKeyHash(keyHash: string): Promise<ApiKeyRecord | null>;
  revokeByIdInProject(
    organizationId: string,
    projectId: string,
    keyId: string,
  ): Promise<ApiKeyRecord | null>;
}

export interface AuditLogRepository {
  record(input: AuditLogInput): Promise<void>;
  listByOrg(
    organizationId: string,
    filter?: {
      projectId?: string;
      action?: string;
      resourceType?: string;
      offset?: number;
      limit?: number;
    },
  ): Promise<AuditLogRecord[]>;
  deleteOlderThan(organizationId: string, cutoffDate: Date): Promise<number>;
}

export interface KnowledgeBaseRecord {
  id: string;
  organizationId: string;
  name: string;
  description?: string;
  embeddingModel: string;
  embeddingDimensions: number;
  indexVersion: number;
  status: KnowledgeBaseStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectKnowledgeBaseRecord {
  id: string;
  organizationId: string;
  projectId: string;
  knowledgeBaseId: string;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface DocumentRecord {
  id: string;
  organizationId: string;
  knowledgeBaseId: string;
  sourceType: DocumentSourceType;
  title: string;
  sourceUri?: string;
  mimeType?: string;
  sizeBytes?: number;
  content?: string;
  contentHash: string;
  version: number;
  status: DocumentLifecycleStatus;
  errorCode?: string;
  errorMessage?: string;
  chunkCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface KnowledgeBaseRepository {
  create(input: {
    organizationId: string;
    name: string;
    description?: string;
    embeddingModel?: string;
    embeddingDimensions?: number;
  }): Promise<KnowledgeBaseRecord>;
  listByOrg(organizationId: string): Promise<KnowledgeBaseRecord[]>;
  findByIdInOrg(
    organizationId: string,
    knowledgeBaseId: string,
  ): Promise<KnowledgeBaseRecord | null>;
  updateByIdInOrg(
    organizationId: string,
    knowledgeBaseId: string,
    input: { name?: string; description?: string; status?: KnowledgeBaseStatus },
  ): Promise<KnowledgeBaseRecord | null>;
  deleteByIdInOrg(organizationId: string, knowledgeBaseId: string): Promise<boolean>;
}

export interface ProjectKnowledgeBaseRepository {
  mapKnowledgeBase(input: {
    organizationId: string;
    projectId: string;
    knowledgeBaseId: string;
    enabled?: boolean;
  }): Promise<ProjectKnowledgeBaseRecord>;
  unmapKnowledgeBase(
    organizationId: string,
    projectId: string,
    knowledgeBaseId: string,
  ): Promise<boolean>;
  listByProjectInOrg(
    organizationId: string,
    projectId: string,
  ): Promise<ProjectKnowledgeBaseRecord[]>;
  listByKnowledgeBaseInOrg(
    organizationId: string,
    knowledgeBaseId: string,
  ): Promise<ProjectKnowledgeBaseRecord[]>;
}

export interface DocumentRepository {
  create(input: {
    organizationId: string;
    knowledgeBaseId: string;
    sourceType: DocumentSourceType;
    title: string;
    sourceUri?: string;
    mimeType?: string;
    sizeBytes?: number;
    content?: string;
    contentHash: string;
    version?: number;
    status?: DocumentLifecycleStatus;
  }): Promise<DocumentRecord>;
  listByKnowledgeBaseInOrg(
    organizationId: string,
    knowledgeBaseId: string,
  ): Promise<DocumentRecord[]>;
  listByOrg(organizationId: string): Promise<DocumentRecord[]>;
  findByIdInOrg(organizationId: string, documentId: string): Promise<DocumentRecord | null>;
  updateByIdInOrg(
    organizationId: string,
    documentId: string,
    input: {
      title?: string;
      content?: string;
      contentHash?: string;
      version?: number;
      status?: DocumentLifecycleStatus;
      errorCode?: string;
      errorMessage?: string;
      chunkCount?: number;
    },
  ): Promise<DocumentRecord | null>;
  markDeletedInOrg(organizationId: string, documentId: string): Promise<DocumentRecord | null>;
}

export interface DocumentChunkRecord {
  id: string;
  organizationId: string;
  knowledgeBaseId: string;
  documentId: string;
  version: number;
  chunkIndex: number;
  content: string;
  tokenCount: number;
  embedding: number[];
  embeddingModel: string;
  metadata: ChunkMetadata;
  createdAt: Date;
}

export interface DocumentChunkInput {
  organizationId: string;
  knowledgeBaseId: string;
  documentId: string;
  version: number;
  chunkIndex: number;
  content: string;
  tokenCount: number;
  embedding: number[];
  embeddingModel: string;
  metadata: ChunkMetadata;
}

export interface DocumentChunkRepository {
  replaceChunksForDocumentVersion(
    organizationId: string,
    documentId: string,
    version: number,
    chunks: DocumentChunkInput[],
  ): Promise<DocumentChunkRecord[]>;
  listByDocumentInOrg(organizationId: string, documentId: string): Promise<DocumentChunkRecord[]>;
  deleteByDocumentInOrg(organizationId: string, documentId: string): Promise<void>;
}

export interface AgentRecord {
  id: string;
  organizationId: string;
  projectId: string;
  name: string;
  activePromptVersionId?: string;
  modelName: string;
  temperature: number;
  maxTokens: number;
  ragTopK: number;
  ragMinScore: number;
  tone: AgentTone;
  language: string;
  enabledTools: string[];
  handoverRules: HandoverRules;
  createdAt: Date;
  updatedAt: Date;
}

export interface PromptVersionRecord {
  id: string;
  organizationId: string;
  projectId: string;
  agentId: string;
  version: number;
  systemPrompt: string;
  createdByUserId: string;
  createdAt: Date;
}

export interface ToolDefinitionRecord {
  id: string;
  organizationId: string;
  projectId: string;
  name: string;
  description: string;
  enabled: boolean;
  requiresApproval: boolean;
  timeoutMs: number;
  allowedEndpoint?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AgentRepository {
  findByProjectInOrg(organizationId: string, projectId: string): Promise<AgentRecord | null>;
  upsertForProject(input: {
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
  }): Promise<AgentRecord>;
  setActivePromptVersion(
    organizationId: string,
    agentId: string,
    promptVersionId: string,
  ): Promise<AgentRecord | null>;
}

export interface PromptVersionRepository {
  create(input: {
    organizationId: string;
    projectId: string;
    agentId: string;
    version: number;
    systemPrompt: string;
    createdByUserId: string;
  }): Promise<PromptVersionRecord>;
  listByAgentInOrg(organizationId: string, agentId: string): Promise<PromptVersionRecord[]>;
  findByIdInOrg(
    organizationId: string,
    promptVersionId: string,
  ): Promise<PromptVersionRecord | null>;
}

export interface ToolDefinitionRepository {
  upsert(input: {
    organizationId: string;
    projectId: string;
    name: string;
    description: string;
    enabled?: boolean;
    requiresApproval?: boolean;
    timeoutMs?: number;
    allowedEndpoint?: string;
  }): Promise<ToolDefinitionRecord>;
  listByProjectInOrg(organizationId: string, projectId: string): Promise<ToolDefinitionRecord[]>;
  findByNameInProject(
    organizationId: string,
    projectId: string,
    name: string,
  ): Promise<ToolDefinitionRecord | null>;
}

export interface ConversationRecord {
  id: string;
  organizationId: string;
  projectId: string;
  endUserId?: string;
  channel: ConversationChannel;
  status: ConversationStatus;
  handoverReason?: string;
  assignedUserId?: string;
  feedback?: ConversationFeedback;
  lastMessageAt: Date;
  endedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface MessageRecord {
  id: string;
  organizationId: string;
  projectId: string;
  conversationId: string;
  senderType: MessageSenderType;
  senderId?: string;
  content: string;
  citations: MessageCitation[];
  aiMetadata?: MessageAiMetadata;
  idempotencyKey?: string;
  replyToMessageId?: string;
  createdAt: Date;
}

export interface UsageRecordInput {
  organizationId: string;
  projectId?: string;
  metricType: UsageMetricType;
  quantity: number;
  idempotencyKey: string;
}

export interface ConversationRepository {
  create(input: {
    organizationId: string;
    projectId: string;
    endUserId?: string;
    channel: ConversationChannel;
  }): Promise<ConversationRecord>;
  findByIdInProject(
    organizationId: string,
    projectId: string,
    conversationId: string,
  ): Promise<ConversationRecord | null>;
  findByIdInOrg(organizationId: string, conversationId: string): Promise<ConversationRecord | null>;
  listByOrg(
    organizationId: string,
    filter?: { projectId?: string; status?: ConversationStatus; offset?: number; limit?: number },
  ): Promise<ConversationRecord[]>;
  updateByIdInProject(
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
  ): Promise<ConversationRecord | null>;
}

export interface MessageRepository {
  create(input: {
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
  }): Promise<MessageRecord>;
  listByConversationInProject(
    organizationId: string,
    projectId: string,
    conversationId: string,
    limit?: number,
  ): Promise<MessageRecord[]>;
  findByIdempotencyKey(
    organizationId: string,
    projectId: string,
    conversationId: string,
    idempotencyKey: string,
  ): Promise<MessageRecord | null>;
  findReplyToMessage(
    organizationId: string,
    projectId: string,
    conversationId: string,
    replyToMessageId: string,
  ): Promise<MessageRecord | null>;
}

export interface UsageRecordRepository {
  recordIdempotent(input: UsageRecordInput): Promise<void>;
  listByOrg(organizationId: string, limit?: number): Promise<UsageRecordInput[]>;
  aggregateByOrg(
    organizationId: string,
    filter?: { since?: Date; projectId?: string },
  ): Promise<Record<UsageMetricType, number>>;
}

export interface TicketRecord {
  id: string;
  organizationId: string;
  projectId: string;
  conversationId: string;
  title: string;
  status: TicketStatus;
  priority: TicketPriority;
  assignedUserId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface TicketRepository {
  create(input: {
    organizationId: string;
    projectId: string;
    conversationId: string;
    title: string;
    priority?: TicketPriority;
    assignedUserId?: string;
  }): Promise<TicketRecord>;
  findByIdInOrg(organizationId: string, ticketId: string): Promise<TicketRecord | null>;
  listByOrg(
    organizationId: string,
    filter?: {
      projectId?: string;
      status?: TicketStatus;
      priority?: TicketPriority;
      offset?: number;
      limit?: number;
    },
  ): Promise<TicketRecord[]>;
  updateByIdInOrg(
    organizationId: string,
    ticketId: string,
    input: {
      title?: string;
      status?: TicketStatus;
      priority?: TicketPriority;
      assignedUserId?: string;
    },
  ): Promise<TicketRecord | null>;
}

export interface WebhookRecord {
  id: string;
  organizationId: string;
  projectId: string;
  url: string;
  description?: string;
  events: WebhookEventType[];
  secretPrefix: string;
  secretHash: string;
  encryptedSecret: string;
  enabled: boolean;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface WebhookRepository {
  create(input: {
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
  }): Promise<WebhookRecord>;
  findByIdInProject(
    organizationId: string,
    projectId: string,
    webhookId: string,
  ): Promise<WebhookRecord | null>;
  listByProjectInOrg(organizationId: string, projectId: string): Promise<WebhookRecord[]>;
  listEnabledForEvent(
    organizationId: string,
    projectId: string,
    eventType: WebhookEventType,
  ): Promise<WebhookRecord[]>;
  updateByIdInProject(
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
  ): Promise<WebhookRecord | null>;
  deleteByIdInProject(
    organizationId: string,
    projectId: string,
    webhookId: string,
  ): Promise<boolean>;
}

export interface WebhookDeliveryRecord {
  id: string;
  organizationId: string;
  projectId: string;
  webhookId: string;
  eventId: string;
  eventType: WebhookEventType;
  payload: Record<string, unknown>;
  status: WebhookDeliveryStatus;
  attemptCount: number;
  maxAttempts: number;
  nextAttemptAt?: Date;
  lastHttpStatus?: number;
  lastError?: string;
  responseSnippet?: string;
  deliveredAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface WebhookDeliveryRepository {
  createIdempotent(input: {
    organizationId: string;
    projectId: string;
    webhookId: string;
    eventId: string;
    eventType: WebhookEventType;
    payload: Record<string, unknown>;
    maxAttempts?: number;
  }): Promise<{ record: WebhookDeliveryRecord; created: boolean }>;
  findByIdInOrg(organizationId: string, deliveryId: string): Promise<WebhookDeliveryRecord | null>;
  listByWebhookInProject(
    organizationId: string,
    projectId: string,
    webhookId: string,
    limit?: number,
  ): Promise<WebhookDeliveryRecord[]>;
  updateDeliveryOutcome(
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
  ): Promise<WebhookDeliveryRecord | null>;
}

export interface ExternalIntegrationRecord {
  id: string;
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
  enabled: boolean;
  requiresApproval: boolean;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ExternalIntegrationRepository {
  create(input: {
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
  }): Promise<ExternalIntegrationRecord>;
  findByIdInProject(
    organizationId: string,
    projectId: string,
    integrationId: string,
  ): Promise<ExternalIntegrationRecord | null>;
  findByNameInProject(
    organizationId: string,
    projectId: string,
    name: string,
  ): Promise<ExternalIntegrationRecord | null>;
  listByProjectInOrg(
    organizationId: string,
    projectId: string,
  ): Promise<ExternalIntegrationRecord[]>;
  updateByIdInProject(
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
  ): Promise<ExternalIntegrationRecord | null>;
  deleteByIdInProject(
    organizationId: string,
    projectId: string,
    integrationId: string,
  ): Promise<boolean>;
}
