import { z, type ZodTypeAny } from "zod";
import { forbiddenError, validationError } from "../../errors/app-error.js";
import type { AiToolDeclaration } from "../../providers/ai.provider.js";
import type {
  AuditLogRepository,
  ToolDefinitionRepository,
  UsageRecordRepository,
} from "../../repositories/types.js";
import type { QuotaService } from "../analytics/quota.service.js";

export interface ToolExecutionContext {
  organizationId: string;
  projectId: string;
  actorId: string;
  requestId: string;
  idempotencyKey?: string;
  approved?: boolean;
}

export interface RegisteredTool {
  name: string;
  description: string;
  parametersJsonSchema: Record<string, unknown>;
  inputSchema: ZodTypeAny;
  defaultRequiresApproval: boolean;
  defaultTimeoutMs: number;
  execute: (
    args: Record<string, unknown>,
    ctx: ToolExecutionContext,
  ) => Promise<Record<string, unknown>>;
}

export interface ToolExecutionOutcome {
  toolName: string;
  status: "executed" | "approval_required" | "rejected" | "failed";
  result?: Record<string, unknown>;
  errorMessage?: string;
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Tool timed out after ${timeoutMs}ms`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class GovernedToolRegistry {
  private readonly tools = new Map<string, RegisteredTool>();
  private readonly idempotencyCache = new Map<string, ToolExecutionOutcome>();

  constructor(
    private readonly deps: {
      toolDefinitions: ToolDefinitionRepository;
      auditLogs: AuditLogRepository;
      usageRecords?: UsageRecordRepository;
      quotaService?: QuotaService;
    },
  ) {}

  registerTool(tool: RegisteredTool): void {
    this.tools.set(tool.name, tool);
  }

  getDeclarationsForAgent(enabledToolNames: string[]): AiToolDeclaration[] {
    const declarations: AiToolDeclaration[] = [];
    for (const name of enabledToolNames) {
      const tool = this.tools.get(name);
      if (tool) {
        declarations.push({
          name: tool.name,
          description: tool.description,
          parametersJsonSchema: tool.parametersJsonSchema,
        });
      }
    }
    return declarations;
  }

  async executeProposedTool(
    params: {
      toolName: string;
      rawArguments: Record<string, unknown>;
      agentEnabledTools: string[];
    },
    ctx: ToolExecutionContext,
  ): Promise<ToolExecutionOutcome> {
    const cacheKey = ctx.idempotencyKey
      ? `${ctx.organizationId}:${ctx.projectId}:${params.toolName}:${ctx.idempotencyKey}`
      : undefined;

    if (cacheKey && this.idempotencyCache.has(cacheKey)) {
      return this.idempotencyCache.get(cacheKey)!;
    }

    const tool = this.tools.get(params.toolName);
    if (!tool) {
      throw forbiddenError(`Tool '${params.toolName}' is not registered.`);
    }

    if (!params.agentEnabledTools.includes(params.toolName)) {
      throw forbiddenError(`Tool '${params.toolName}' is not enabled for this agent.`);
    }

    const override = await this.deps.toolDefinitions.findByNameInProject(
      ctx.organizationId,
      ctx.projectId,
      params.toolName,
    );

    if (override && !override.enabled) {
      throw forbiddenError(`Tool '${params.toolName}' is disabled for this project.`);
    }

    const parsedArgs = tool.inputSchema.safeParse(params.rawArguments);
    if (!parsedArgs.success) {
      throw validationError(
        `Invalid arguments for tool '${params.toolName}'.`,
        parsedArgs.error.issues,
      );
    }

    const requiresApproval = override ? override.requiresApproval : tool.defaultRequiresApproval;
    if (requiresApproval && !ctx.approved) {
      const outcome: ToolExecutionOutcome = {
        toolName: params.toolName,
        status: "approval_required",
        result: { message: "Explicit approval is required before executing this action." },
      };

      await this.deps.auditLogs.record({
        organizationId: ctx.organizationId,
        projectId: ctx.projectId,
        actorType: "user",
        actorId: ctx.actorId,
        action: "agent.tool_approval_required",
        resourceType: "tool",
        resourceId: params.toolName,
        requestId: ctx.requestId,
      });

      return outcome;
    }

    const timeoutMs = override ? override.timeoutMs : tool.defaultTimeoutMs;
    if (this.deps.quotaService) {
      await this.deps.quotaService.assertWithinUsageQuota(ctx.organizationId, "tool_execution", 1);
    }

    try {
      const result = await runWithTimeout(
        tool.execute(parsedArgs.data as Record<string, unknown>, ctx),
        timeoutMs,
      );
      const outcome: ToolExecutionOutcome = {
        toolName: params.toolName,
        status: "executed",
        result,
      };

      if (cacheKey) {
        this.idempotencyCache.set(cacheKey, outcome);
      }

      if (this.deps.usageRecords) {
        await this.deps.usageRecords.recordIdempotent({
          organizationId: ctx.organizationId,
          projectId: ctx.projectId,
          metricType: "tool_execution",
          quantity: 1,
          idempotencyKey: `tool_${ctx.requestId}_${params.toolName}_${ctx.idempotencyKey ?? "once"}`,
        });
      }

      await this.deps.auditLogs.record({
        organizationId: ctx.organizationId,
        projectId: ctx.projectId,
        actorType: "user",
        actorId: ctx.actorId,
        action: "agent.tool_executed",
        resourceType: "tool",
        resourceId: params.toolName,
        requestId: ctx.requestId,
      });

      return outcome;
    } catch (err) {
      const outcome: ToolExecutionOutcome = {
        toolName: params.toolName,
        status: "failed",
        errorMessage: err instanceof Error ? err.message : "Tool execution failed.",
      };

      await this.deps.auditLogs.record({
        organizationId: ctx.organizationId,
        projectId: ctx.projectId,
        actorType: "user",
        actorId: ctx.actorId,
        action: "agent.tool_failed",
        resourceType: "tool",
        resourceId: params.toolName,
        metadata: { error: outcome.errorMessage },
        requestId: ctx.requestId,
      });

      return outcome;
    }
  }
}

export function registerDefaultPlatformTools(registry: GovernedToolRegistry): void {
  registry.registerTool({
    name: "knowledge_search",
    description: "Search the project's enabled knowledge bases for relevant facts.",
    parametersJsonSchema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
    inputSchema: z.object({ query: z.string().min(1).max(500) }),
    defaultRequiresApproval: false,
    defaultTimeoutMs: 5000,
    async execute(args) {
      return { acknowledgedQuery: args.query };
    },
  });

  registry.registerTool({
    name: "create_support_ticket",
    description: "Create a follow-up support ticket for the customer.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        priority: { type: "string", enum: ["low", "medium", "high", "urgent"] },
      },
      required: ["title"],
    },
    inputSchema: z.object({
      title: z.string().min(3).max(200),
      priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
    }),
    defaultRequiresApproval: true,
    defaultTimeoutMs: 5000,
    async execute(args) {
      return {
        ticketCreated: true,
        title: args.title,
        priority: args.priority,
      };
    },
  });

  registry.registerTool({
    name: "request_handover",
    description: "Escalate the conversation to a human support agent.",
    parametersJsonSchema: {
      type: "object",
      properties: { reason: { type: "string" } },
      required: ["reason"],
    },
    inputSchema: z.object({ reason: z.string().min(2).max(500) }),
    defaultRequiresApproval: false,
    defaultTimeoutMs: 5000,
    async execute(args) {
      return { handoverRequested: true, reason: args.reason };
    },
  });
}
