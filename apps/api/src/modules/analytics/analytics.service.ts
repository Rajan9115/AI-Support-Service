import { notFoundError } from "../../errors/app-error.js";
import type { MetricsRegistry, MetricsSnapshot } from "../../infrastructure/metrics/metrics.js";
import type { OrganizationPlan } from "../../models/organization.model.js";
import type { UsageMetricType } from "../../models/usage-record.model.js";
import type {
  AuditLogRecord,
  AuditLogRepository,
  ConversationRepository,
  DocumentRepository,
  ProjectKnowledgeBaseRepository,
  ProjectRepository,
  TicketRepository,
  UsageRecordRepository,
} from "../../repositories/types.js";
import type { PlanQuotas, QuotaService } from "./quota.service.js";

export interface AnalyticsOverview {
  organizationId: string;
  projectId?: string;
  plan: OrganizationPlan;
  quotas: PlanQuotas;
  periodStart: string;
  windowDays: number;
  projectCount: number;
  usage: {
    currentPeriod: Record<UsageMetricType, number>;
    window: Record<UsageMetricType, number>;
  };
  conversations: {
    total: number;
    byStatus: Record<string, number>;
    feedback: { positive: number; negative: number };
    resolutionRatePercent: number;
  };
  tickets: {
    total: number;
    byStatus: Record<string, number>;
    byPriority: Record<string, number>;
  };
  ingestion: {
    totalDocuments: number;
    completedDocuments: number;
    failedDocuments: number;
    totalChunks: number;
  };
  runtimeMetrics?: MetricsSnapshot;
}

export interface AnalyticsServiceDeps {
  projects: ProjectRepository;
  projectKnowledgeBases: ProjectKnowledgeBaseRepository;
  documents: DocumentRepository;
  conversations: ConversationRepository;
  tickets: TicketRepository;
  usageRecords: UsageRecordRepository;
  auditLogs: AuditLogRepository;
  quotaService: QuotaService;
  metrics?: MetricsRegistry;
}

export class AnalyticsService {
  constructor(private readonly deps: AnalyticsServiceDeps) {}

  async getOverview(
    organizationId: string,
    filter: { projectId?: string; days?: number } = {},
  ): Promise<AnalyticsOverview> {
    if (filter.projectId) {
      const project = await this.deps.projects.findByIdInOrg(organizationId, filter.projectId);
      if (!project) {
        throw notFoundError("Project not found.");
      }
    }

    const windowDays = filter.days ?? 30;
    const windowSince = new Date(Date.now() - windowDays * 86_400_000);

    const [quotaSummary, windowUsage, conversationsList, ticketsList, allDocs, projectKbMappings] =
      await Promise.all([
        this.deps.quotaService.getOrganizationQuotasAndUsage(organizationId),
        this.deps.usageRecords.aggregateByOrg(organizationId, {
          since: windowSince,
          projectId: filter.projectId,
        }),
        this.deps.conversations.listByOrg(organizationId, {
          projectId: filter.projectId,
          limit: 1000,
        }),
        this.deps.tickets.listByOrg(organizationId, {
          projectId: filter.projectId,
          limit: 1000,
        }),
        this.deps.documents.listByOrg(organizationId),
        filter.projectId
          ? this.deps.projectKnowledgeBases.listByProjectInOrg(organizationId, filter.projectId)
          : Promise.resolve(null),
      ]);

    const mappedKbSet = projectKbMappings
      ? new Set(projectKbMappings.map((m) => m.knowledgeBaseId))
      : null;
    const scopedDocs = mappedKbSet
      ? allDocs.filter((d) => mappedKbSet.has(d.knowledgeBaseId))
      : allDocs;

    const byStatus: Record<string, number> = {
      ai_active: 0,
      handover_requested: 0,
      human_active: 0,
      resolved: 0,
      closed: 0,
    };
    const feedback = { positive: 0, negative: 0 };

    for (const conv of conversationsList) {
      byStatus[conv.status] = (byStatus[conv.status] ?? 0) + 1;
      if (conv.feedback?.rating === "positive") feedback.positive += 1;
      if (conv.feedback?.rating === "negative") feedback.negative += 1;
    }

    const resolvedTotal = (byStatus.resolved ?? 0) + (byStatus.closed ?? 0);
    const resolutionRatePercent =
      conversationsList.length > 0
        ? Math.round((resolvedTotal / conversationsList.length) * 1000) / 10
        : 0;

    const ticketStatus: Record<string, number> = {
      open: 0,
      in_progress: 0,
      resolved: 0,
      closed: 0,
    };
    const ticketPriority: Record<string, number> = {
      low: 0,
      medium: 0,
      high: 0,
      urgent: 0,
    };

    for (const t of ticketsList) {
      ticketStatus[t.status] = (ticketStatus[t.status] ?? 0) + 1;
      ticketPriority[t.priority] = (ticketPriority[t.priority] ?? 0) + 1;
    }

    let completedDocuments = 0;
    let failedDocuments = 0;
    let totalChunks = 0;
    for (const doc of scopedDocs) {
      if (doc.status === "completed") completedDocuments += 1;
      if (doc.status === "failed") failedDocuments += 1;
      totalChunks += doc.chunkCount;
    }

    return {
      organizationId,
      projectId: filter.projectId,
      plan: quotaSummary.plan,
      quotas: quotaSummary.quotas,
      periodStart: quotaSummary.periodStart.toISOString(),
      windowDays,
      projectCount: quotaSummary.projectCount,
      usage: {
        currentPeriod: quotaSummary.usage,
        window: windowUsage,
      },
      conversations: {
        total: conversationsList.length,
        byStatus,
        feedback,
        resolutionRatePercent,
      },
      tickets: {
        total: ticketsList.length,
        byStatus: ticketStatus,
        byPriority: ticketPriority,
      },
      ingestion: {
        totalDocuments: scopedDocs.length,
        completedDocuments,
        failedDocuments,
        totalChunks,
      },
      runtimeMetrics: this.deps.metrics?.toJsonSnapshot(),
    };
  }

  async listAuditLogs(
    organizationId: string,
    filter: {
      projectId?: string;
      action?: string;
      resourceType?: string;
      offset?: number;
      limit?: number;
    },
  ): Promise<AuditLogRecord[]> {
    return this.deps.auditLogs.listByOrg(organizationId, filter);
  }

  async applyAuditRetention(
    organizationId: string,
    actorId: string,
    retentionDays: number,
    requestId: string,
  ): Promise<{ deletedCount: number; cutoffDate: string }> {
    const cutoffDate = new Date(Date.now() - retentionDays * 86_400_000);
    const deletedCount = await this.deps.auditLogs.deleteOlderThan(organizationId, cutoffDate);

    await this.deps.auditLogs.record({
      organizationId,
      actorType: "user",
      actorId,
      action: "audit_log.retention_applied",
      resourceType: "audit_log",
      resourceId: organizationId,
      metadata: { retentionDays, deletedCount, cutoffDate: cutoffDate.toISOString() },
      requestId,
    });

    return { deletedCount, cutoffDate: cutoffDate.toISOString() };
  }

  getMetricsSnapshot(): MetricsSnapshot | undefined {
    return this.deps.metrics?.toJsonSnapshot();
  }
}
