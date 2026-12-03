import { randomUUID } from "node:crypto";
import {
  DEFAULT_EMBEDDING_DIMENSIONS,
  DEFAULT_GEMINI_EMBEDDING_MODEL,
  DEFAULT_GEMINI_MODEL,
} from "@resolveai/shared";
import type { CoreRepositories } from "../container.js";
import type { UsageMetricType } from "../models/usage-record.model.js";
import type {
  AgentRecord,
  ApiKeyRecord,
  AuditLogRecord,
  ConversationRecord,
  DocumentRecord,
  ExternalIntegrationRecord,
  KnowledgeBaseRecord,
  MemberRecord,
  MessageRecord,
  OrganizationRecord,
  ProjectKnowledgeBaseRecord,
  ProjectRecord,
  PromptVersionRecord,
  SessionRecord,
  TicketRecord,
  ToolDefinitionRecord,
  UsageRecordInput,
  UserRecord,
  WebhookDeliveryRecord,
  WebhookRecord,
} from "../repositories/types.js";

export function createInMemoryRepositories(): CoreRepositories & {
  auditLogsList: AuditLogRecord[];
} {
  const users: UserRecord[] = [];
  const sessions: SessionRecord[] = [];
  const organizations: OrganizationRecord[] = [];
  const members: MemberRecord[] = [];
  const projects: ProjectRecord[] = [];
  const apiKeys: ApiKeyRecord[] = [];
  const knowledgeBases: KnowledgeBaseRecord[] = [];
  const projectKnowledgeBases: ProjectKnowledgeBaseRecord[] = [];
  const documents: DocumentRecord[] = [];
  const agents: AgentRecord[] = [];
  const promptVersions: PromptVersionRecord[] = [];
  const toolDefinitions: ToolDefinitionRecord[] = [];
  const conversations: ConversationRecord[] = [];
  const messages: MessageRecord[] = [];
  const usageRecords: Array<UsageRecordInput & { createdAt: Date }> = [];
  const tickets: TicketRecord[] = [];
  const webhooks: WebhookRecord[] = [];
  const webhookDeliveries: WebhookDeliveryRecord[] = [];
  const externalIntegrations: ExternalIntegrationRecord[] = [];
  const auditLogsList: AuditLogRecord[] = [];

  return {
    auditLogsList,
    users: {
      async findByEmail(email) {
        return users.find((u) => u.email === email.toLowerCase()) ?? null;
      },
      async findById(id) {
        return users.find((u) => u.id === id) ?? null;
      },
      async create(input) {
        const now = new Date();
        const record: UserRecord = {
          id: randomUUID(),
          email: input.email.toLowerCase(),
          passwordHash: input.passwordHash,
          name: input.name,
          status: "active",
          createdAt: now,
          updatedAt: now,
        };
        users.push(record);
        return record;
      },
    },
    sessions: {
      async create(input) {
        const record: SessionRecord = {
          id: randomUUID(),
          userId: input.userId,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
          createdAt: new Date(),
        };
        sessions.push(record);
        return record;
      },
      async findById(id) {
        return sessions.find((s) => s.id === id) ?? null;
      },
      async findByTokenHash(tokenHash) {
        return sessions.find((s) => s.tokenHash === tokenHash) ?? null;
      },
      async revokeById(id) {
        const found = sessions.find((s) => s.id === id);
        if (found) found.revokedAt = new Date();
      },
      async rotateToken(id, newTokenHash, newExpiresAt) {
        const found = sessions.find((s) => s.id === id);
        if (found) {
          found.tokenHash = newTokenHash;
          found.expiresAt = newExpiresAt;
        }
      },
    },
    organizations: {
      async create(input) {
        const now = new Date();
        const record: OrganizationRecord = {
          id: randomUUID(),
          name: input.name,
          slug: input.slug.toLowerCase(),
          plan: "free",
          status: "active",
          createdAt: now,
          updatedAt: now,
        };
        organizations.push(record);
        return record;
      },
      async findById(id) {
        return organizations.find((o) => o.id === id) ?? null;
      },
      async findBySlug(slug) {
        return organizations.find((o) => o.slug === slug.toLowerCase()) ?? null;
      },
      async updateById(id, input) {
        const found = organizations.find((o) => o.id === id);
        if (!found) return null;
        if (input.name !== undefined) found.name = input.name;
        found.updatedAt = new Date();
        return found;
      },
      async addMember(input) {
        const now = new Date();
        const record: MemberRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          userId: input.userId,
          role: input.role,
          status: input.status,
          createdAt: now,
          updatedAt: now,
        };
        members.push(record);
        return record;
      },
      async findMember(organizationId, userId) {
        return (
          members.find((m) => m.organizationId === organizationId && m.userId === userId) ?? null
        );
      },
      async listMembersByUser(userId) {
        return members.filter((m) => m.userId === userId && m.status === "active");
      },
      async listMembersByOrganization(organizationId) {
        return members.filter((m) => m.organizationId === organizationId);
      },
      async updateMemberRole(organizationId, memberId, role) {
        const found = members.find((m) => m.id === memberId && m.organizationId === organizationId);
        if (!found) return null;
        found.role = role;
        found.updatedAt = new Date();
        return found;
      },
      async revokeMember(organizationId, memberId) {
        const found = members.find((m) => m.id === memberId && m.organizationId === organizationId);
        if (!found) return null;
        found.status = "revoked";
        found.updatedAt = new Date();
        return found;
      },
    },
    projects: {
      async create(input) {
        const now = new Date();
        const record: ProjectRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          name: input.name,
          slug: input.slug.toLowerCase(),
          publicId: input.publicId,
          allowedOrigins: input.allowedOrigins,
          status: "active",
          createdAt: now,
          updatedAt: now,
        };
        projects.push(record);
        return record;
      },
      async findByIdInOrg(organizationId, projectId) {
        return (
          projects.find((p) => p.id === projectId && p.organizationId === organizationId) ?? null
        );
      },
      async findByPublicId(publicId) {
        return projects.find((p) => p.publicId === publicId) ?? null;
      },
      async findBySlugInOrg(organizationId, slug) {
        return (
          projects.find(
            (p) => p.organizationId === organizationId && p.slug === slug.toLowerCase(),
          ) ?? null
        );
      },
      async listByOrg(organizationId) {
        return projects.filter((p) => p.organizationId === organizationId);
      },
      async updateByIdInOrg(organizationId, projectId, input) {
        const found = projects.find(
          (p) => p.id === projectId && p.organizationId === organizationId,
        );
        if (!found) return null;
        if (input.name !== undefined) found.name = input.name;
        if (input.allowedOrigins !== undefined) found.allowedOrigins = input.allowedOrigins;
        if (input.status !== undefined) found.status = input.status;
        found.updatedAt = new Date();
        return found;
      },
      async deleteByIdInOrg(organizationId, projectId) {
        const idx = projects.findIndex(
          (p) => p.id === projectId && p.organizationId === organizationId,
        );
        if (idx === -1) return false;
        projects.splice(idx, 1);
        return true;
      },
      async isOriginAllowed(origin) {
        return projects.some((p) => p.status === "active" && p.allowedOrigins.includes(origin));
      },
    },
    apiKeys: {
      async create(input) {
        const now = new Date();
        const record: ApiKeyRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          projectId: input.projectId,
          name: input.name,
          keyPrefix: input.keyPrefix,
          keyHash: input.keyHash,
          scopes: input.scopes,
          expiresAt: input.expiresAt,
          createdByUserId: input.createdByUserId,
          createdAt: now,
          updatedAt: now,
        };
        apiKeys.push(record);
        return record;
      },
      async listByProjectInOrg(organizationId, projectId) {
        return apiKeys.filter(
          (k) => k.organizationId === organizationId && k.projectId === projectId,
        );
      },
      async findByIdInProject(organizationId, projectId, keyId) {
        return (
          apiKeys.find(
            (k) =>
              k.id === keyId && k.organizationId === organizationId && k.projectId === projectId,
          ) ?? null
        );
      },
      async findActiveByKeyHash(keyHash) {
        return apiKeys.find((k) => k.keyHash === keyHash && !k.revokedAt) ?? null;
      },
      async revokeByIdInProject(organizationId, projectId, keyId) {
        const found = apiKeys.find(
          (k) =>
            k.id === keyId &&
            k.organizationId === organizationId &&
            k.projectId === projectId &&
            !k.revokedAt,
        );
        if (!found) return null;
        found.revokedAt = new Date();
        found.updatedAt = new Date();
        return found;
      },
    },
    auditLogs: {
      async record(input) {
        auditLogsList.push({
          ...input,
          id: randomUUID(),
          createdAt: new Date(),
        });
      },
      async listByOrg(organizationId, filter = {}) {
        const offset = filter.offset ?? 0;
        const limit = filter.limit ?? 50;
        return auditLogsList
          .filter((a) => {
            if (a.organizationId !== organizationId) return false;
            if (filter.projectId && a.projectId !== filter.projectId) return false;
            if (filter.action && a.action !== filter.action) return false;
            if (filter.resourceType && a.resourceType !== filter.resourceType) return false;
            return true;
          })
          .slice()
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(offset, offset + limit);
      },
      async deleteOlderThan(organizationId, cutoffDate) {
        let removed = 0;
        for (let i = auditLogsList.length - 1; i >= 0; i--) {
          const entry = auditLogsList[i]!;
          if (entry.organizationId === organizationId && entry.createdAt < cutoffDate) {
            auditLogsList.splice(i, 1);
            removed += 1;
          }
        }
        return removed;
      },
    },
    knowledgeBases: {
      async create(input) {
        const now = new Date();
        const record: KnowledgeBaseRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          name: input.name,
          description: input.description,
          embeddingModel: input.embeddingModel ?? DEFAULT_GEMINI_EMBEDDING_MODEL,
          embeddingDimensions: input.embeddingDimensions ?? DEFAULT_EMBEDDING_DIMENSIONS,
          indexVersion: 1,
          status: "active",
          createdAt: now,
          updatedAt: now,
        };
        knowledgeBases.push(record);
        return record;
      },
      async listByOrg(organizationId) {
        return knowledgeBases.filter((kb) => kb.organizationId === organizationId);
      },
      async findByIdInOrg(organizationId, knowledgeBaseId) {
        return (
          knowledgeBases.find(
            (kb) => kb.id === knowledgeBaseId && kb.organizationId === organizationId,
          ) ?? null
        );
      },
      async updateByIdInOrg(organizationId, knowledgeBaseId, input) {
        const found = knowledgeBases.find(
          (kb) => kb.id === knowledgeBaseId && kb.organizationId === organizationId,
        );
        if (!found) return null;
        if (input.name !== undefined) found.name = input.name;
        if (input.description !== undefined) found.description = input.description;
        if (input.status !== undefined) found.status = input.status;
        found.updatedAt = new Date();
        return found;
      },
      async deleteByIdInOrg(organizationId, knowledgeBaseId) {
        const idx = knowledgeBases.findIndex(
          (kb) => kb.id === knowledgeBaseId && kb.organizationId === organizationId,
        );
        if (idx === -1) return false;
        knowledgeBases.splice(idx, 1);
        return true;
      },
    },
    projectKnowledgeBases: {
      async mapKnowledgeBase(input) {
        const existing = projectKnowledgeBases.find(
          (m) => m.projectId === input.projectId && m.knowledgeBaseId === input.knowledgeBaseId,
        );
        if (existing) {
          existing.enabled = input.enabled ?? true;
          existing.updatedAt = new Date();
          return existing;
        }
        const now = new Date();
        const record: ProjectKnowledgeBaseRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          projectId: input.projectId,
          knowledgeBaseId: input.knowledgeBaseId,
          enabled: input.enabled ?? true,
          createdAt: now,
          updatedAt: now,
        };
        projectKnowledgeBases.push(record);
        return record;
      },
      async unmapKnowledgeBase(organizationId, projectId, knowledgeBaseId) {
        const idx = projectKnowledgeBases.findIndex(
          (m) =>
            m.organizationId === organizationId &&
            m.projectId === projectId &&
            m.knowledgeBaseId === knowledgeBaseId,
        );
        if (idx === -1) return false;
        projectKnowledgeBases.splice(idx, 1);
        return true;
      },
      async listByProjectInOrg(organizationId, projectId) {
        return projectKnowledgeBases.filter(
          (m) => m.organizationId === organizationId && m.projectId === projectId,
        );
      },
      async listByKnowledgeBaseInOrg(organizationId, knowledgeBaseId) {
        return projectKnowledgeBases.filter(
          (m) => m.organizationId === organizationId && m.knowledgeBaseId === knowledgeBaseId,
        );
      },
    },
    documents: {
      async create(input) {
        const now = new Date();
        const record: DocumentRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          knowledgeBaseId: input.knowledgeBaseId,
          sourceType: input.sourceType,
          title: input.title,
          sourceUri: input.sourceUri,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes,
          content: input.content,
          contentHash: input.contentHash,
          version: input.version ?? 1,
          status: input.status ?? "pending",
          chunkCount: 0,
          createdAt: now,
          updatedAt: now,
        };
        documents.push(record);
        return record;
      },
      async listByKnowledgeBaseInOrg(organizationId, knowledgeBaseId) {
        return documents.filter(
          (d) =>
            d.organizationId === organizationId &&
            d.knowledgeBaseId === knowledgeBaseId &&
            d.status !== "deleted",
        );
      },
      async listByOrg(organizationId) {
        return documents.filter(
          (d) => d.organizationId === organizationId && d.status !== "deleted",
        );
      },
      async findByIdInOrg(organizationId, documentId) {
        return (
          documents.find((d) => d.id === documentId && d.organizationId === organizationId) ?? null
        );
      },
      async updateByIdInOrg(organizationId, documentId, input) {
        const found = documents.find(
          (d) => d.id === documentId && d.organizationId === organizationId,
        );
        if (!found) return null;
        if (input.title !== undefined) found.title = input.title;
        if (input.content !== undefined) found.content = input.content;
        if (input.contentHash !== undefined) found.contentHash = input.contentHash;
        if (input.version !== undefined) found.version = input.version;
        if (input.status !== undefined) found.status = input.status;
        if ("errorCode" in input) found.errorCode = input.errorCode;
        if ("errorMessage" in input) found.errorMessage = input.errorMessage;
        if (input.chunkCount !== undefined) found.chunkCount = input.chunkCount;
        found.updatedAt = new Date();
        return found;
      },
      async markDeletedInOrg(organizationId, documentId) {
        const found = documents.find(
          (d) =>
            d.id === documentId && d.organizationId === organizationId && d.status !== "deleted",
        );
        if (!found) return null;
        found.status = "deleted";
        found.updatedAt = new Date();
        return found;
      },
    },
    agents: {
      async findByProjectInOrg(organizationId, projectId) {
        return (
          agents.find((a) => a.organizationId === organizationId && a.projectId === projectId) ??
          null
        );
      },
      async upsertForProject(input) {
        const existing = agents.find(
          (a) => a.organizationId === input.organizationId && a.projectId === input.projectId,
        );
        const now = new Date();
        if (existing) {
          existing.name = input.name;
          if (input.modelName !== undefined) existing.modelName = input.modelName;
          if (input.temperature !== undefined) existing.temperature = input.temperature;
          if (input.maxTokens !== undefined) existing.maxTokens = input.maxTokens;
          if (input.ragTopK !== undefined) existing.ragTopK = input.ragTopK;
          if (input.ragMinScore !== undefined) existing.ragMinScore = input.ragMinScore;
          if (input.tone !== undefined) existing.tone = input.tone;
          if (input.language !== undefined) existing.language = input.language;
          if (input.enabledTools !== undefined) existing.enabledTools = input.enabledTools;
          if (input.handoverRules !== undefined) existing.handoverRules = input.handoverRules;
          existing.updatedAt = now;
          return existing;
        }
        const record: AgentRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          projectId: input.projectId,
          name: input.name,
          activePromptVersionId: input.activePromptVersionId,
          modelName: input.modelName ?? DEFAULT_GEMINI_MODEL,
          temperature: input.temperature ?? 0.2,
          maxTokens: input.maxTokens ?? 1024,
          ragTopK: input.ragTopK ?? 5,
          ragMinScore: input.ragMinScore ?? 0.65,
          tone: input.tone ?? "professional",
          language: input.language ?? "en",
          enabledTools: input.enabledTools ?? ["knowledge_search", "request_handover"],
          handoverRules: input.handoverRules ?? {
            allowCustomerRequest: true,
            minConfidenceScore: 0.65,
            sensitiveKeywords: ["fraud", "chargeback", "legal"],
          },
          createdAt: now,
          updatedAt: now,
        };
        agents.push(record);
        return record;
      },
      async setActivePromptVersion(organizationId, agentId, promptVersionId) {
        const found = agents.find((a) => a.id === agentId && a.organizationId === organizationId);
        if (!found) return null;
        found.activePromptVersionId = promptVersionId;
        found.updatedAt = new Date();
        return found;
      },
    },
    promptVersions: {
      async create(input) {
        const record: PromptVersionRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          projectId: input.projectId,
          agentId: input.agentId,
          version: input.version,
          systemPrompt: input.systemPrompt,
          createdByUserId: input.createdByUserId,
          createdAt: new Date(),
        };
        promptVersions.push(record);
        return record;
      },
      async listByAgentInOrg(organizationId, agentId) {
        return promptVersions
          .filter((p) => p.organizationId === organizationId && p.agentId === agentId)
          .sort((a, b) => b.version - a.version);
      },
      async findByIdInOrg(organizationId, promptVersionId) {
        return (
          promptVersions.find(
            (p) => p.id === promptVersionId && p.organizationId === organizationId,
          ) ?? null
        );
      },
    },
    toolDefinitions: {
      async upsert(input) {
        const existing = toolDefinitions.find(
          (t) =>
            t.organizationId === input.organizationId &&
            t.projectId === input.projectId &&
            t.name === input.name,
        );
        const now = new Date();
        if (existing) {
          existing.description = input.description;
          if (input.enabled !== undefined) existing.enabled = input.enabled;
          if (input.requiresApproval !== undefined)
            existing.requiresApproval = input.requiresApproval;
          if (input.timeoutMs !== undefined) existing.timeoutMs = input.timeoutMs;
          if (input.allowedEndpoint !== undefined) existing.allowedEndpoint = input.allowedEndpoint;
          existing.updatedAt = now;
          return existing;
        }
        const record: ToolDefinitionRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          projectId: input.projectId,
          name: input.name,
          description: input.description,
          enabled: input.enabled ?? true,
          requiresApproval: input.requiresApproval ?? false,
          timeoutMs: input.timeoutMs ?? 5000,
          allowedEndpoint: input.allowedEndpoint,
          createdAt: now,
          updatedAt: now,
        };
        toolDefinitions.push(record);
        return record;
      },
      async listByProjectInOrg(organizationId, projectId) {
        return toolDefinitions.filter(
          (t) => t.organizationId === organizationId && t.projectId === projectId,
        );
      },
      async findByNameInProject(organizationId, projectId, name) {
        return (
          toolDefinitions.find(
            (t) =>
              t.organizationId === organizationId && t.projectId === projectId && t.name === name,
          ) ?? null
        );
      },
    },
    conversations: {
      async create(input) {
        const now = new Date();
        const record: ConversationRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          projectId: input.projectId,
          endUserId: input.endUserId,
          channel: input.channel,
          status: "ai_active",
          lastMessageAt: now,
          createdAt: now,
          updatedAt: now,
        };
        conversations.push(record);
        return record;
      },
      async findByIdInProject(organizationId, projectId, conversationId) {
        return (
          conversations.find(
            (c) =>
              c.id === conversationId &&
              c.organizationId === organizationId &&
              c.projectId === projectId,
          ) ?? null
        );
      },
      async findByIdInOrg(organizationId, conversationId) {
        return (
          conversations.find(
            (c) => c.id === conversationId && c.organizationId === organizationId,
          ) ?? null
        );
      },
      async listByOrg(organizationId, filter = {}) {
        const offset = filter.offset ?? 0;
        const limit = filter.limit ?? 50;
        return conversations
          .filter((c) => {
            if (c.organizationId !== organizationId) return false;
            if (filter.projectId && c.projectId !== filter.projectId) return false;
            if (filter.status && c.status !== filter.status) return false;
            return true;
          })
          .slice(offset, offset + limit);
      },
      async updateByIdInProject(organizationId, projectId, conversationId, input) {
        const found = conversations.find(
          (c) =>
            c.id === conversationId &&
            c.organizationId === organizationId &&
            c.projectId === projectId,
        );
        if (!found) return null;
        if (input.status !== undefined) found.status = input.status;
        if (input.handoverReason !== undefined) found.handoverReason = input.handoverReason;
        if (input.assignedUserId !== undefined) found.assignedUserId = input.assignedUserId;
        if (input.feedback !== undefined) found.feedback = input.feedback;
        if (input.lastMessageAt !== undefined) found.lastMessageAt = input.lastMessageAt;
        if (input.endedAt !== undefined) found.endedAt = input.endedAt;
        found.updatedAt = new Date();
        return found;
      },
    },
    messages: {
      async create(input) {
        const record: MessageRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          projectId: input.projectId,
          conversationId: input.conversationId,
          senderType: input.senderType,
          senderId: input.senderId,
          content: input.content,
          citations: input.citations ?? [],
          aiMetadata: input.aiMetadata,
          idempotencyKey: input.idempotencyKey,
          replyToMessageId: input.replyToMessageId,
          createdAt: new Date(),
        };
        messages.push(record);
        return record;
      },
      async listByConversationInProject(organizationId, projectId, conversationId, limit = 100) {
        return messages
          .filter(
            (m) =>
              m.organizationId === organizationId &&
              m.projectId === projectId &&
              m.conversationId === conversationId,
          )
          .slice(0, limit);
      },
      async findByIdempotencyKey(organizationId, projectId, conversationId, idempotencyKey) {
        return (
          messages.find(
            (m) =>
              m.organizationId === organizationId &&
              m.projectId === projectId &&
              m.conversationId === conversationId &&
              m.idempotencyKey === idempotencyKey,
          ) ?? null
        );
      },
      async findReplyToMessage(organizationId, projectId, conversationId, replyToMessageId) {
        return (
          messages.find(
            (m) =>
              m.organizationId === organizationId &&
              m.projectId === projectId &&
              m.conversationId === conversationId &&
              m.replyToMessageId === replyToMessageId,
          ) ?? null
        );
      },
    },
    usageRecords: {
      async recordIdempotent(input) {
        const exists = usageRecords.some(
          (u) =>
            u.organizationId === input.organizationId &&
            u.metricType === input.metricType &&
            u.idempotencyKey === input.idempotencyKey,
        );
        if (!exists) {
          usageRecords.push({ ...input, createdAt: new Date() });
        }
      },
      async listByOrg(organizationId, limit = 100) {
        return usageRecords.filter((u) => u.organizationId === organizationId).slice(0, limit);
      },
      async aggregateByOrg(organizationId, filter = {}) {
        const totals: Record<UsageMetricType, number> = {
          runtime_message: 0,
          ai_input_tokens: 0,
          ai_output_tokens: 0,
          ingestion_chunks: 0,
          tool_execution: 0,
        };
        for (const item of usageRecords) {
          if (item.organizationId !== organizationId) continue;
          if (filter.projectId && item.projectId !== filter.projectId) continue;
          if (filter.since && item.createdAt < filter.since) continue;
          totals[item.metricType] += item.quantity;
        }
        return totals;
      },
    },
    tickets: {
      async create(input) {
        const now = new Date();
        const record: TicketRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          projectId: input.projectId,
          conversationId: input.conversationId,
          title: input.title,
          status: "open",
          priority: input.priority ?? "medium",
          assignedUserId: input.assignedUserId,
          createdAt: now,
          updatedAt: now,
        };
        tickets.push(record);
        return record;
      },
      async findByIdInOrg(organizationId, ticketId) {
        return (
          tickets.find((t) => t.id === ticketId && t.organizationId === organizationId) ?? null
        );
      },
      async listByOrg(organizationId, filter = {}) {
        const offset = filter.offset ?? 0;
        const limit = filter.limit ?? 50;
        return tickets
          .filter((t) => {
            if (t.organizationId !== organizationId) return false;
            if (filter.projectId && t.projectId !== filter.projectId) return false;
            if (filter.status && t.status !== filter.status) return false;
            if (filter.priority && t.priority !== filter.priority) return false;
            return true;
          })
          .slice(offset, offset + limit);
      },
      async updateByIdInOrg(organizationId, ticketId, input) {
        const found = tickets.find((t) => t.id === ticketId && t.organizationId === organizationId);
        if (!found) return null;
        if (input.title !== undefined) found.title = input.title;
        if (input.status !== undefined) found.status = input.status;
        if (input.priority !== undefined) found.priority = input.priority;
        if (input.assignedUserId !== undefined) found.assignedUserId = input.assignedUserId;
        found.updatedAt = new Date();
        return found;
      },
    },
    webhooks: {
      async create(input) {
        const now = new Date();
        const record: WebhookRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          projectId: input.projectId,
          url: input.url,
          description: input.description,
          events: input.events,
          secretPrefix: input.secretPrefix,
          secretHash: input.secretHash,
          encryptedSecret: input.encryptedSecret,
          enabled: input.enabled ?? true,
          createdByUserId: input.createdByUserId,
          createdAt: now,
          updatedAt: now,
        };
        webhooks.push(record);
        return record;
      },
      async findByIdInProject(organizationId, projectId, webhookId) {
        return (
          webhooks.find(
            (w) =>
              w.id === webhookId &&
              w.organizationId === organizationId &&
              w.projectId === projectId,
          ) ?? null
        );
      },
      async listByProjectInOrg(organizationId, projectId) {
        return webhooks.filter(
          (w) => w.organizationId === organizationId && w.projectId === projectId,
        );
      },
      async listEnabledForEvent(organizationId, projectId, eventType) {
        return webhooks.filter(
          (w) =>
            w.organizationId === organizationId &&
            w.projectId === projectId &&
            w.enabled &&
            w.events.includes(eventType),
        );
      },
      async updateByIdInProject(organizationId, projectId, webhookId, input) {
        const found = webhooks.find(
          (w) =>
            w.id === webhookId && w.organizationId === organizationId && w.projectId === projectId,
        );
        if (!found) return null;
        if (input.url !== undefined) found.url = input.url;
        if (input.description !== undefined) found.description = input.description;
        if (input.events !== undefined) found.events = input.events;
        if (input.enabled !== undefined) found.enabled = input.enabled;
        if (input.secretPrefix !== undefined) found.secretPrefix = input.secretPrefix;
        if (input.secretHash !== undefined) found.secretHash = input.secretHash;
        if (input.encryptedSecret !== undefined) found.encryptedSecret = input.encryptedSecret;
        found.updatedAt = new Date();
        return found;
      },
      async deleteByIdInProject(organizationId, projectId, webhookId) {
        const idx = webhooks.findIndex(
          (w) =>
            w.id === webhookId && w.organizationId === organizationId && w.projectId === projectId,
        );
        if (idx === -1) return false;
        webhooks.splice(idx, 1);
        return true;
      },
    },
    webhookDeliveries: {
      async createIdempotent(input) {
        const existing = webhookDeliveries.find(
          (d) => d.webhookId === input.webhookId && d.eventId === input.eventId,
        );
        if (existing) {
          return { record: existing, created: false };
        }
        const now = new Date();
        const record: WebhookDeliveryRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          projectId: input.projectId,
          webhookId: input.webhookId,
          eventId: input.eventId,
          eventType: input.eventType,
          payload: input.payload,
          status: "pending",
          attemptCount: 0,
          maxAttempts: input.maxAttempts ?? 4,
          createdAt: now,
          updatedAt: now,
        };
        webhookDeliveries.push(record);
        return { record, created: true };
      },
      async findByIdInOrg(organizationId, deliveryId) {
        return (
          webhookDeliveries.find(
            (d) => d.id === deliveryId && d.organizationId === organizationId,
          ) ?? null
        );
      },
      async listByWebhookInProject(organizationId, projectId, webhookId, limit = 50) {
        return webhookDeliveries
          .filter(
            (d) =>
              d.organizationId === organizationId &&
              d.projectId === projectId &&
              d.webhookId === webhookId,
          )
          .slice()
          .reverse()
          .slice(0, limit);
      },
      async updateDeliveryOutcome(organizationId, deliveryId, input) {
        const found = webhookDeliveries.find(
          (d) => d.id === deliveryId && d.organizationId === organizationId,
        );
        if (!found) return null;
        found.status = input.status;
        found.attemptCount = input.attemptCount;
        found.nextAttemptAt = input.nextAttemptAt;
        found.lastHttpStatus = input.lastHttpStatus;
        found.lastError = input.lastError;
        found.responseSnippet = input.responseSnippet;
        found.deliveredAt = input.deliveredAt;
        found.updatedAt = new Date();
        return found;
      },
    },
    externalIntegrations: {
      async create(input) {
        const now = new Date();
        const record: ExternalIntegrationRecord = {
          id: randomUUID(),
          organizationId: input.organizationId,
          projectId: input.projectId,
          name: input.name,
          description: input.description,
          baseUrl: input.baseUrl,
          allowedPaths: input.allowedPaths,
          method: input.method,
          timeoutMs: input.timeoutMs,
          maxResponseBytes: input.maxResponseBytes,
          authType: input.authType,
          authHeaderName: input.authHeaderName,
          encryptedSecret: input.encryptedSecret,
          secretHint: input.secretHint,
          enabled: input.enabled ?? true,
          requiresApproval: input.requiresApproval ?? false,
          createdByUserId: input.createdByUserId,
          createdAt: now,
          updatedAt: now,
        };
        externalIntegrations.push(record);
        return record;
      },
      async findByIdInProject(organizationId, projectId, integrationId) {
        return (
          externalIntegrations.find(
            (i) =>
              i.id === integrationId &&
              i.organizationId === organizationId &&
              i.projectId === projectId,
          ) ?? null
        );
      },
      async findByNameInProject(organizationId, projectId, name) {
        return (
          externalIntegrations.find(
            (i) =>
              i.name === name && i.organizationId === organizationId && i.projectId === projectId,
          ) ?? null
        );
      },
      async listByProjectInOrg(organizationId, projectId) {
        return externalIntegrations.filter(
          (i) => i.organizationId === organizationId && i.projectId === projectId,
        );
      },
      async updateByIdInProject(organizationId, projectId, integrationId, input) {
        const found = externalIntegrations.find(
          (i) =>
            i.id === integrationId &&
            i.organizationId === organizationId &&
            i.projectId === projectId,
        );
        if (!found) return null;
        if (input.name !== undefined) found.name = input.name;
        if (input.description !== undefined) found.description = input.description;
        if (input.baseUrl !== undefined) found.baseUrl = input.baseUrl;
        if (input.allowedPaths !== undefined) found.allowedPaths = input.allowedPaths;
        if (input.method !== undefined) found.method = input.method;
        if (input.timeoutMs !== undefined) found.timeoutMs = input.timeoutMs;
        if (input.maxResponseBytes !== undefined) found.maxResponseBytes = input.maxResponseBytes;
        if (input.authType !== undefined) found.authType = input.authType;
        if (input.authHeaderName !== undefined) found.authHeaderName = input.authHeaderName;
        if (input.encryptedSecret !== undefined) found.encryptedSecret = input.encryptedSecret;
        if (input.secretHint !== undefined) found.secretHint = input.secretHint;
        if (input.enabled !== undefined) found.enabled = input.enabled;
        if (input.requiresApproval !== undefined) found.requiresApproval = input.requiresApproval;
        found.updatedAt = new Date();
        return found;
      },
      async deleteByIdInProject(organizationId, projectId, integrationId) {
        const idx = externalIntegrations.findIndex(
          (i) =>
            i.id === integrationId &&
            i.organizationId === organizationId &&
            i.projectId === projectId,
        );
        if (idx === -1) return false;
        externalIntegrations.splice(idx, 1);
        return true;
      },
    },
  };
}
