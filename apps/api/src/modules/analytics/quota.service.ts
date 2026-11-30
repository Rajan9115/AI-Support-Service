import { quotaExceededError, notFoundError } from "../../errors/app-error.js";
import type { MetricsRegistry } from "../../infrastructure/metrics/metrics.js";
import type { OrganizationPlan } from "../../models/organization.model.js";
import type { UsageMetricType } from "../../models/usage-record.model.js";
import type {
  OrganizationRepository,
  ProjectRepository,
  UsageRecordRepository,
} from "../../repositories/types.js";

export interface PlanQuotas {
  monthlyRuntimeMessages: number;
  monthlyAiTokens: number;
  monthlyToolExecutions: number;
  maxProjects: number;
  requestsPerMinute: number;
}

export const PLAN_QUOTAS_BY_TIER: Record<OrganizationPlan, PlanQuotas> = {
  free: {
    monthlyRuntimeMessages: 1_000,
    monthlyAiTokens: 500_000,
    monthlyToolExecutions: 100,
    maxProjects: 2,
    requestsPerMinute: 60,
  },
  starter: {
    monthlyRuntimeMessages: 25_000,
    monthlyAiTokens: 5_000_000,
    monthlyToolExecutions: 2_500,
    maxProjects: 10,
    requestsPerMinute: 180,
  },
  pro: {
    monthlyRuntimeMessages: 100_000,
    monthlyAiTokens: 25_000_000,
    monthlyToolExecutions: 10_000,
    maxProjects: 50,
    requestsPerMinute: 600,
  },
  enterprise: {
    monthlyRuntimeMessages: 1_000_000,
    monthlyAiTokens: 250_000_000,
    monthlyToolExecutions: 100_000,
    maxProjects: 500,
    requestsPerMinute: 2_000,
  },
};

export interface QuotaServiceDeps {
  organizations: OrganizationRepository;
  projects: ProjectRepository;
  usageRecords: UsageRecordRepository;
  metrics?: MetricsRegistry;
  planQuotasOverride?: Partial<Record<OrganizationPlan, Partial<PlanQuotas>>>;
}

export function getUtcMonthStart(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
}

export class QuotaService {
  constructor(private readonly deps: QuotaServiceDeps) {}

  getQuotasForPlan(plan: OrganizationPlan): PlanQuotas {
    const base = PLAN_QUOTAS_BY_TIER[plan];
    const override = this.deps.planQuotasOverride?.[plan];
    return override ? { ...base, ...override } : { ...base };
  }

  async getOrganizationQuotasAndUsage(organizationId: string): Promise<{
    plan: OrganizationPlan;
    quotas: PlanQuotas;
    periodStart: Date;
    usage: Record<UsageMetricType, number>;
    projectCount: number;
  }> {
    const org = await this.deps.organizations.findById(organizationId);
    if (!org) {
      throw notFoundError("Organization not found.");
    }

    const periodStart = getUtcMonthStart();
    const [usage, orgProjects] = await Promise.all([
      this.deps.usageRecords.aggregateByOrg(organizationId, { since: periodStart }),
      this.deps.projects.listByOrg(organizationId),
    ]);

    return {
      plan: org.plan,
      quotas: this.getQuotasForPlan(org.plan),
      periodStart,
      usage,
      projectCount: orgProjects.filter((p) => p.status === "active").length,
    };
  }

  async assertWithinUsageQuota(
    organizationId: string,
    metric: "runtime_message" | "tool_execution",
    additionalQuantity: number = 1,
  ): Promise<void> {
    const { plan, quotas, usage } = await this.getOrganizationQuotasAndUsage(organizationId);

    if (metric === "runtime_message") {
      if (usage.runtime_message + additionalQuantity > quotas.monthlyRuntimeMessages) {
        this.deps.metrics?.recordQuotaRejection();
        throw quotaExceededError(
          `Monthly runtime message quota exceeded for '${plan}' plan (${quotas.monthlyRuntimeMessages}).`,
          [{ metric, limit: quotas.monthlyRuntimeMessages, used: usage.runtime_message }],
        );
      }

      const usedTokens = usage.ai_input_tokens + usage.ai_output_tokens;
      if (usedTokens > quotas.monthlyAiTokens) {
        this.deps.metrics?.recordQuotaRejection();
        throw quotaExceededError(
          `Monthly AI token quota exceeded for '${plan}' plan (${quotas.monthlyAiTokens}).`,
          [{ metric: "ai_tokens", limit: quotas.monthlyAiTokens, used: usedTokens }],
        );
      }
      return;
    }

    if (usage.tool_execution + additionalQuantity > quotas.monthlyToolExecutions) {
      this.deps.metrics?.recordQuotaRejection();
      throw quotaExceededError(
        `Monthly tool execution quota exceeded for '${plan}' plan (${quotas.monthlyToolExecutions}).`,
        [{ metric, limit: quotas.monthlyToolExecutions, used: usage.tool_execution }],
      );
    }
  }

  async assertCanCreateProject(organizationId: string): Promise<void> {
    const { plan, quotas, projectCount } = await this.getOrganizationQuotasAndUsage(organizationId);
    if (projectCount >= quotas.maxProjects) {
      this.deps.metrics?.recordQuotaRejection();
      throw quotaExceededError(
        `Active project limit exceeded for '${plan}' plan (${quotas.maxProjects}).`,
        [{ metric: "max_projects", limit: quotas.maxProjects, used: projectCount }],
      );
    }
  }
}
