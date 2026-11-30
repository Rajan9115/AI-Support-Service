import {
  LocalPrivateObjectStorage,
  type ObjectStorageAdapter,
} from "./infrastructure/storage/object-storage.js";
import { createRequireAuthMiddleware, createRequireTenantMiddleware } from "./middleware/auth.js";
import { AuthService } from "./modules/auth/auth.service.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { createDocumentRouter } from "./modules/knowledge-bases/document.routes.js";
import { createKnowledgeBaseRouter } from "./modules/knowledge-bases/knowledge-base.routes.js";
import { KnowledgeBaseService } from "./modules/knowledge-bases/knowledge-base.service.js";
import type { IngestionQueueAdapter } from "./modules/ingestion/ingestion.queue.js";
import { OrganizationService } from "./modules/organizations/organization.service.js";
import { createOrganizationRouter } from "./modules/organizations/organization.routes.js";
import { ProjectService } from "./modules/projects/project.service.js";
import { createProjectRouter } from "./modules/projects/project.routes.js";
import {
  MongooseApiKeyRepository,
  MongooseAuditLogRepository,
  MongooseDocumentRepository,
  MongooseKnowledgeBaseRepository,
  MongooseOrganizationRepository,
  MongooseProjectKnowledgeBaseRepository,
  MongooseProjectRepository,
  MongooseSessionRepository,
  MongooseUserRepository,
} from "./repositories/mongoose.repositories.js";
import type {
  ApiKeyRepository,
  AuditLogRepository,
  DocumentRepository,
  KnowledgeBaseRepository,
  OrganizationRepository,
  ProjectKnowledgeBaseRepository,
  ProjectRepository,
  SessionRepository,
  UserRepository,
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
  };
}

export function createV1Modules(params: {
  repositories: CoreRepositories;
  sessionSecret: string;
  isProduction: boolean;
  storage?: ObjectStorageAdapter;
  ingestionQueue?: IngestionQueueAdapter;
}) {
  const { repositories } = params;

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

  return {
    authService,
    organizationService,
    projectService,
    knowledgeBaseService,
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
      requireAuth,
      requireTenant,
    }),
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
  };
}
