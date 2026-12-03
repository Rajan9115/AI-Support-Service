import type { Logger } from "pino";
import { createLogger } from "./infrastructure/logger/logger.js";
import { MetricsRegistry } from "./infrastructure/metrics/metrics.js";
import { noopRealtimeEmitter, type RealtimeEmitter } from "./infrastructure/realtime/socket.js";
import type { OrganizationPlan } from "./models/organization.model.js";
import {
  LocalPrivateObjectStorage,
  type ObjectStorageAdapter,
} from "./infrastructure/storage/object-storage.js";
import { createRequireAuthMiddleware, createRequireTenantMiddleware } from "./middleware/auth.js";
import { createRequireRuntimeAuthMiddleware } from "./middleware/runtime-auth.js";
import { createAgentRouter } from "./modules/agents/agent.routes.js";
import { AgentService } from "./modules/agents/agent.service.js";
import { EscalationPolicyService } from "./modules/agents/escalation.service.js";
import {
  GovernedToolRegistry,
  registerDefaultPlatformTools,
} from "./modules/agents/tool-registry.js";
import { createAnalyticsRouter } from "./modules/analytics/analytics.routes.js";
import { AnalyticsService } from "./modules/analytics/analytics.service.js";
import { QuotaService, type PlanQuotas } from "./modules/analytics/quota.service.js";
import { AuthService } from "./modules/auth/auth.service.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { createIntegrationRouter } from "./modules/integrations/integration.routes.js";
import {
  ExternalIntegrationService,
  registerExternalIntegrationTool,
} from "./modules/integrations/integration.service.js";
import { createDocumentRouter } from "./modules/knowledge-bases/document.routes.js";
import { createKnowledgeBaseRouter } from "./modules/knowledge-bases/knowledge-base.routes.js";
import { KnowledgeBaseService } from "./modules/knowledge-bases/knowledge-base.service.js";
import type { IngestionQueueAdapter } from "./modules/ingestion/ingestion.queue.js";
import { OrganizationService } from "./modules/organizations/organization.service.js";
import { createOrganizationRouter } from "./modules/organizations/organization.routes.js";
import { ProjectService } from "./modules/projects/project.service.js";
import { createProjectRouter } from "./modules/projects/project.routes.js";
import { RagService } from "./modules/rag/rag.service.js";
import { createRuntimeRouter } from "./modules/runtime/runtime.routes.js";
import { RuntimeService } from "./modules/runtime/runtime.service.js";
import { createSupportRouters } from "./modules/support/support.routes.js";
import { SupportService } from "./modules/support/support.service.js";
import type { WebhookQueueAdapter } from "./modules/webhooks/webhook.queue.js";
import { createWebhookRouter } from "./modules/webhooks/webhook.routes.js";
import { WebhookService } from "./modules/webhooks/webhook.service.js";
import type { AiProvider } from "./providers/ai.provider.js";
import type { DnsLookupFn } from "./security/ssrf-guard.js";
import {
  MongooseAgentRepository,
  MongooseApiKeyRepository,
  MongooseAuditLogRepository,
  MongooseConversationRepository,
  MongooseDocumentRepository,
  MongooseExternalIntegrationRepository,
  MongooseKnowledgeBaseRepository,
  MongooseMessageRepository,
  MongooseOrganizationRepository,
  MongooseProjectKnowledgeBaseRepository,
  MongooseProjectRepository,
  MongoosePromptVersionRepository,
  MongooseSessionRepository,
  MongooseTicketRepository,
  MongooseToolDefinitionRepository,
  MongooseUsageRecordRepository,
  MongooseUserRepository,
  MongooseWebhookDeliveryRepository,
  MongooseWebhookRepository,
} from "./repositories/mongoose.repositories.js";
import {
  MongooseVectorSearchRepository,
  type VectorSearchRepository,
} from "./repositories/vector-search.repository.js";
import type {
  AgentRepository,
  ApiKeyRepository,
  AuditLogRepository,
  ConversationRepository,
  DocumentRepository,
  ExternalIntegrationRepository,
  KnowledgeBaseRepository,
  MessageRepository,
  OrganizationRepository,
  ProjectKnowledgeBaseRepository,
  ProjectRepository,
  PromptVersionRepository,
  SessionRepository,
  TicketRepository,
  ToolDefinitionRepository,
  UsageRecordRepository,
  UserRepository,
  WebhookDeliveryRepository,
  WebhookRepository,
} from "./repositories/types.js";

export interface CoreRepositories {
  users: UserRepository;
  sessions: SessionRepository;
  organizations: OrganizationRepository;
  projects: ProjectRepository;
  apiKeys: ApiKeyRepository;
  auditLogs: AuditLogRepository;
  knowledgeBases: KnowledgeBaseRepository;
  projectKnowledgeBases: ProjectKnowledgeBaseRepository;
  documents: DocumentRepository;
  agents: AgentRepository;
  promptVersions: PromptVersionRepository;
  toolDefinitions: ToolDefinitionRepository;
  conversations: ConversationRepository;
  messages: MessageRepository;
  usageRecords: UsageRecordRepository;
  tickets: TicketRepository;
  webhooks: WebhookRepository;
  webhookDeliveries: WebhookDeliveryRepository;
  externalIntegrations: ExternalIntegrationRepository;
}

export function createMongooseRepositories(): CoreRepositories {
  return {
    users: new MongooseUserRepository(),
    sessions: new MongooseSessionRepository(),
    organizations: new MongooseOrganizationRepository(),
    projects: new MongooseProjectRepository(),
    apiKeys: new MongooseApiKeyRepository(),
    auditLogs: new MongooseAuditLogRepository(),
    knowledgeBases: new MongooseKnowledgeBaseRepository(),
    projectKnowledgeBases: new MongooseProjectKnowledgeBaseRepository(),
    documents: new MongooseDocumentRepository(),
    agents: new MongooseAgentRepository(),
    promptVersions: new MongoosePromptVersionRepository(),
    toolDefinitions: new MongooseToolDefinitionRepository(),
    conversations: new MongooseConversationRepository(),
    messages: new MongooseMessageRepository(),
    usageRecords: new MongooseUsageRecordRepository(),
    tickets: new MongooseTicketRepository(),
    webhooks: new MongooseWebhookRepository(),
    webhookDeliveries: new MongooseWebhookDeliveryRepository(),
    externalIntegrations: new MongooseExternalIntegrationRepository(),
  };
}

export function createV1Modules(params: {
  repositories: CoreRepositories;
  sessionSecret: string;
  isProduction: boolean;
  storage?: ObjectStorageAdapter;
  ingestionQueue?: IngestionQueueAdapter;
  webhookQueue?: WebhookQueueAdapter;
  webhookFetch?: typeof fetch;
  webhookDnsLookup?: DnsLookupFn;
  webhookMaxDeliveryAttempts?: number;
  integrationFetch?: typeof fetch;
  integrationDnsLookup?: DnsLookupFn;
  aiProvider?: AiProvider;
  vectorSearch?: VectorSearchRepository;
  logger?: Logger;
  realtime?: RealtimeEmitter;
  metrics?: MetricsRegistry;
  planQuotasOverride?: Partial<Record<OrganizationPlan, Partial<PlanQuotas>>>;
}) {
  const { repositories } = params;
  const metrics = params.metrics ?? new MetricsRegistry();

  const quotaService = new QuotaService({
    organizations: repositories.organizations,
    projects: repositories.projects,
    usageRecords: repositories.usageRecords,
    metrics,
    planQuotasOverride: params.planQuotasOverride,
  });

  const authService = new AuthService({
    users: repositories.users,
    sessions: repositories.sessions,
    organizations: repositories.organizations,
    auditLogs: repositories.auditLogs,
    sessionSecret: params.sessionSecret,
  });

  const organizationService = new OrganizationService({
    organizations: repositories.organizations,
    users: repositories.users,
    auditLogs: repositories.auditLogs,
  });

  const projectService = new ProjectService({
    projects: repositories.projects,
    apiKeys: repositories.apiKeys,
    auditLogs: repositories.auditLogs,
    quotaService,
  });

  const storage =
    params.storage ?? new LocalPrivateObjectStorage(".storage/private", params.sessionSecret);

  const knowledgeBaseService = new KnowledgeBaseService({
    knowledgeBases: repositories.knowledgeBases,
    projectKnowledgeBases: repositories.projectKnowledgeBases,
    documents: repositories.documents,
    projects: repositories.projects,
    storage,
    auditLogs: repositories.auditLogs,
    ingestionQueue: params.ingestionQueue,
    defaultEmbeddingModel: params.aiProvider?.model,
    defaultEmbeddingDimensions: params.aiProvider?.dimensions,
  });

  const logger = params.logger ?? createLogger("info");
  const webhookService = new WebhookService({
    projects: repositories.projects,
    webhooks: repositories.webhooks,
    webhookDeliveries: repositories.webhookDeliveries,
    auditLogs: repositories.auditLogs,
    sessionSecret: params.sessionSecret,
    webhookQueue: params.webhookQueue,
    logger,
    dnsLookup: params.webhookDnsLookup,
    fetchImpl: params.webhookFetch,
    maxDeliveryAttempts: params.webhookMaxDeliveryAttempts,
    metrics,
  });

  const integrationService = new ExternalIntegrationService({
    projects: repositories.projects,
    externalIntegrations: repositories.externalIntegrations,
    auditLogs: repositories.auditLogs,
    sessionSecret: params.sessionSecret,
    dnsLookup: params.integrationDnsLookup,
    fetchImpl: params.integrationFetch,
  });

  const ragService = params.aiProvider
    ? new RagService({
        projects: repositories.projects,
        knowledgeBases: repositories.knowledgeBases,
        projectKnowledgeBases: repositories.projectKnowledgeBases,
        vectorSearch: params.vectorSearch ?? new MongooseVectorSearchRepository(),
        aiProvider: params.aiProvider,
        logger,
      })
    : undefined;

  const toolRegistry = new GovernedToolRegistry({
    toolDefinitions: repositories.toolDefinitions,
    auditLogs: repositories.auditLogs,
    usageRecords: repositories.usageRecords,
    quotaService,
  });
  registerDefaultPlatformTools(toolRegistry);
  registerExternalIntegrationTool(toolRegistry, integrationService);

  const escalationPolicy = new EscalationPolicyService();

  const agentService = new AgentService({
    projects: repositories.projects,
    agents: repositories.agents,
    promptVersions: repositories.promptVersions,
    toolDefinitions: repositories.toolDefinitions,
    auditLogs: repositories.auditLogs,
    ragService,
    toolRegistry,
    escalationPolicy,
    defaultModelName: params.aiProvider?.defaultModel,
  });

  const runtimeService = new RuntimeService({
    projects: repositories.projects,
    agents: repositories.agents,
    promptVersions: repositories.promptVersions,
    knowledgeBases: repositories.knowledgeBases,
    projectKnowledgeBases: repositories.projectKnowledgeBases,
    conversations: repositories.conversations,
    messages: repositories.messages,
    usageRecords: repositories.usageRecords,
    vectorSearch: params.vectorSearch,
    aiProvider: params.aiProvider,
    ragService,
    escalationPolicy,
    sessionSecret: params.sessionSecret,
    webhookDispatcher: webhookService,
    quotaService,
    metrics,
    logger,
  });

  const requireRuntimeAuth = createRequireRuntimeAuthMiddleware({
    sessionSecret: params.sessionSecret,
    projectService,
    projects: repositories.projects,
  });

  const requireAuth = createRequireAuthMiddleware({
    sessionSecret: params.sessionSecret,
    isSessionActive: async (sessionId, userId) => {
      const session = await repositories.sessions.findById(sessionId);
      if (!session || session.userId !== userId || session.revokedAt) {
        return false;
      }
      if (session.expiresAt <= new Date()) {
        return false;
      }
      const user = await repositories.users.findById(userId);
      return Boolean(user && user.status === "active");
    },
    resolveMembership: async (userId, requestedOrgId) => {
      if (requestedOrgId) {
        const member = await repositories.organizations.findMember(requestedOrgId, userId);
        if (!member || member.status !== "active") {
          return null;
        }
        return { organizationId: member.organizationId, role: member.role };
      }
      const memberships = await repositories.organizations.listMembersByUser(userId);
      const first = memberships[0];
      if (!first) {
        return null;
      }
      return { organizationId: first.organizationId, role: first.role };
    },
  });

  const requireTenant = createRequireTenantMiddleware({
    resolveMembership: async (userId, requestedOrgId) => {
      if (requestedOrgId) {
        const member = await repositories.organizations.findMember(requestedOrgId, userId);
        if (!member || member.status !== "active") {
          return null;
        }
        return { organizationId: member.organizationId, role: member.role };
      }
      const memberships = await repositories.organizations.listMembersByUser(userId);
      const first = memberships[0];
      if (!first) {
        return null;
      }
      return { organizationId: first.organizationId, role: first.role };
    },
  });

  const agentRouter = createAgentRouter({ agentService });
  const webhookRouter = createWebhookRouter({ webhookService });
  const integrationRouter = createIntegrationRouter({ integrationService });

  const supportService = new SupportService({
    conversations: repositories.conversations,
    messages: repositories.messages,
    tickets: repositories.tickets,
    organizations: repositories.organizations,
    auditLogs: repositories.auditLogs,
    realtime: params.realtime ?? noopRealtimeEmitter,
    webhookDispatcher: webhookService,
    logger,
  });

  const supportRouters = createSupportRouters({
    supportService,
    requireAuth,
    requireTenant,
  });

  const analyticsService = new AnalyticsService({
    projects: repositories.projects,
    projectKnowledgeBases: repositories.projectKnowledgeBases,
    documents: repositories.documents,
    conversations: repositories.conversations,
    tickets: repositories.tickets,
    usageRecords: repositories.usageRecords,
    auditLogs: repositories.auditLogs,
    quotaService,
    metrics,
  });

  const analyticsRouter = createAnalyticsRouter({
    analyticsService,
    requireAuth,
    requireTenant,
  });

  return {
    authService,
    organizationService,
    projectService,
    knowledgeBaseService,
    agentService,
    runtimeService,
    supportService,
    webhookService,
    integrationService,
    quotaService,
    analyticsService,
    metrics,
    toolRegistry,
    ragService,
    authRouter: createAuthRouter({
      authService,
      requireAuth,
      isProduction: params.isProduction,
    }),
    organizationRouter: createOrganizationRouter({
      organizationService,
      requireAuth,
      requireTenant,
    }),
    projectRouter: createProjectRouter({
      projectService,
      knowledgeBaseService,
      agentRouter,
      webhookRouter,
      integrationRouter,
      requireAuth,
      requireTenant,
    }),
    webhookRouter,
    integrationRouter,
    knowledgeBaseRouter: createKnowledgeBaseRouter({
      knowledgeBaseService,
      requireAuth,
      requireTenant,
    }),
    documentRouter: createDocumentRouter({
      knowledgeBaseService,
      requireAuth,
      requireTenant,
    }),
    runtimeRouter: createRuntimeRouter({
      runtimeService,
      requireRuntimeAuth,
    }),
    conversationsRouter: supportRouters.conversationsRouter,
    ticketsRouter: supportRouters.ticketsRouter,
    analyticsRouter,
  };
}
