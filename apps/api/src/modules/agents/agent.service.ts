import { notFoundError } from "../../errors/app-error.js";
import type { AgentTone, HandoverRules } from "../../models/agent.model.js";
import type {
  AgentRecord,
  AgentRepository,
  AuditLogRepository,
  ProjectRepository,
  PromptVersionRecord,
  PromptVersionRepository,
  ToolDefinitionRecord,
  ToolDefinitionRepository,
} from "../../repositories/types.js";
import { assertSafePublicUrl } from "../../security/ssrf-guard.js";
import type { RagAnswerResult, RagService } from "../rag/rag.service.js";
import { EscalationPolicyService, type EscalationDecision } from "./escalation.service.js";
import type { GovernedToolRegistry, ToolExecutionOutcome } from "./tool-registry.js";

const DEFAULT_SYSTEM_PROMPT =
  "Answer customer questions politely, accurately, and strictly using verified company documentation.";
const MAX_TOOL_ITERATIONS = 3;

export interface AgentServiceDeps {
  projects: ProjectRepository;
  agents: AgentRepository;
  promptVersions: PromptVersionRepository;
  toolDefinitions: ToolDefinitionRepository;
  auditLogs: AuditLogRepository;
  ragService?: RagService;
  toolRegistry: GovernedToolRegistry;
  escalationPolicy: EscalationPolicyService;
  defaultModelName?: string;
}

export interface AgentOrchestrationResult {
  answer: string;
  citations: RagAnswerResult["citations"];
  grounded: boolean;
  escalation: EscalationDecision;
  toolExecutions: ToolExecutionOutcome[];
  metadata: {
    agentId: string;
    promptVersion: string;
    model: string;
  };
}

export class AgentService {
  constructor(private readonly deps: AgentServiceDeps) {}

  async getAgent(organizationId: string, projectId: string): Promise<AgentRecord> {
    const project = await this.deps.projects.findByIdInOrg(organizationId, projectId);
    if (!project) {
      throw notFoundError("Project not found.");
    }
    const agent = await this.deps.agents.findByProjectInOrg(organizationId, projectId);
    if (!agent) {
      throw notFoundError("Agent is not configured for this project.");
    }
    return agent;
  }

  async upsertAgent(
    organizationId: string,
    projectId: string,
    actorId: string,
    input: {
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
      systemPrompt?: string;
    },
    requestId: string,
  ): Promise<AgentRecord> {
    const project = await this.deps.projects.findByIdInOrg(organizationId, projectId);
    if (!project) {
      throw notFoundError("Project not found.");
    }

    const existing = await this.deps.agents.findByProjectInOrg(organizationId, projectId);
    let agent = await this.deps.agents.upsertForProject({
      organizationId,
      projectId,
      name: input.name,
      modelName: input.modelName ?? (!existing ? this.deps.defaultModelName : undefined),
      temperature: input.temperature,
      maxTokens: input.maxTokens,
      ragTopK: input.ragTopK,
      ragMinScore: input.ragMinScore,
      tone: input.tone,
      language: input.language,
      enabledTools: input.enabledTools,
      handoverRules: input.handoverRules,
    });

    if (!existing && !agent.activePromptVersionId) {
      const prompt = await this.deps.promptVersions.create({
        organizationId,
        projectId,
        agentId: agent.id,
        version: 1,
        systemPrompt: input.systemPrompt ?? DEFAULT_SYSTEM_PROMPT,
        createdByUserId: actorId,
      });
      const updated = await this.deps.agents.setActivePromptVersion(
        organizationId,
        agent.id,
        prompt.id,
      );
      if (updated) agent = updated;
    }

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: existing ? "agent.updated" : "agent.created",
      resourceType: "agent",
      resourceId: agent.id,
      requestId,
    });

    return agent;
  }

  async listPromptVersions(
    organizationId: string,
    projectId: string,
  ): Promise<PromptVersionRecord[]> {
    const agent = await this.getAgent(organizationId, projectId);
    return this.deps.promptVersions.listByAgentInOrg(organizationId, agent.id);
  }

  async createPromptVersion(
    organizationId: string,
    projectId: string,
    actorId: string,
    input: { systemPrompt: string; activate?: boolean },
    requestId: string,
  ): Promise<PromptVersionRecord> {
    const agent = await this.getAgent(organizationId, projectId);
    const existing = await this.deps.promptVersions.listByAgentInOrg(organizationId, agent.id);
    const maxVersion = existing.reduce((max, item) => Math.max(max, item.version), 0);

    const created = await this.deps.promptVersions.create({
      organizationId,
      projectId,
      agentId: agent.id,
      version: maxVersion + 1,
      systemPrompt: input.systemPrompt,
      createdByUserId: actorId,
    });

    if (input.activate !== false) {
      await this.deps.agents.setActivePromptVersion(organizationId, agent.id, created.id);
    }

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: "agent.prompt_created",
      resourceType: "prompt_version",
      resourceId: created.id,
      metadata: { version: created.version, activated: input.activate !== false },
      requestId,
    });

    return created;
  }

  async activatePromptVersion(
    organizationId: string,
    projectId: string,
    promptVersionId: string,
    actorId: string,
    requestId: string,
  ): Promise<AgentRecord> {
    const agent = await this.getAgent(organizationId, projectId);
    const prompt = await this.deps.promptVersions.findByIdInOrg(organizationId, promptVersionId);
    if (!prompt || prompt.agentId !== agent.id || prompt.projectId !== projectId) {
      throw notFoundError("Prompt version not found for this agent.");
    }

    const updated = await this.deps.agents.setActivePromptVersion(
      organizationId,
      agent.id,
      prompt.id,
    );
    if (!updated) {
      throw notFoundError("Agent not found.");
    }

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: "agent.prompt_activated",
      resourceType: "prompt_version",
      resourceId: prompt.id,
      metadata: { version: prompt.version },
      requestId,
    });

    return updated;
  }

  async configureToolDefinition(
    organizationId: string,
    projectId: string,
    actorId: string,
    input: {
      name: string;
      description: string;
      enabled?: boolean;
      requiresApproval?: boolean;
      timeoutMs?: number;
      allowedEndpoint?: string;
    },
    requestId: string,
  ): Promise<ToolDefinitionRecord> {
    const project = await this.deps.projects.findByIdInOrg(organizationId, projectId);
    if (!project) {
      throw notFoundError("Project not found.");
    }

    if (input.allowedEndpoint) {
      await assertSafePublicUrl(input.allowedEndpoint);
    }

    const record = await this.deps.toolDefinitions.upsert({
      organizationId,
      projectId,
      ...input,
    });

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: "agent.tool_configured",
      resourceType: "tool_definition",
      resourceId: record.id,
      metadata: { name: record.name, enabled: record.enabled },
      requestId,
    });

    return record;
  }

  async runAgentTurn(
    organizationId: string,
    projectId: string,
    actorId: string,
    input: {
      message: string;
      proposedToolCalls?: Array<{
        name: string;
        arguments: Record<string, unknown>;
        approved?: boolean;
        idempotencyKey?: string;
      }>;
    },
    requestId: string,
  ): Promise<AgentOrchestrationResult> {
    const agent = await this.getAgent(organizationId, projectId);
    const activePrompt = agent.activePromptVersionId
      ? await this.deps.promptVersions.findByIdInOrg(organizationId, agent.activePromptVersionId)
      : null;

    const promptVersionLabel = activePrompt ? `v${activePrompt.version}` : "default";
    const escalationDecision = this.deps.escalationPolicy.evaluateCustomerMessage(
      input.message,
      agent.handoverRules,
    );

    if (escalationDecision.shouldEscalate) {
      return {
        answer:
          "I'm transferring your conversation to a human support specialist who can help you further.",
        citations: [],
        grounded: false,
        escalation: escalationDecision,
        toolExecutions: [],
        metadata: {
          agentId: agent.id,
          promptVersion: promptVersionLabel,
          model: agent.modelName,
        },
      };
    }

    const toolExecutions: ToolExecutionOutcome[] = [];
    const proposedCalls = (input.proposedToolCalls ?? []).slice(0, MAX_TOOL_ITERATIONS);
    for (const call of proposedCalls) {
      const outcome = await this.deps.toolRegistry.executeProposedTool(
        {
          toolName: call.name,
          rawArguments: call.arguments,
          agentEnabledTools: agent.enabledTools,
        },
        {
          organizationId,
          projectId,
          actorId,
          requestId,
          approved: call.approved,
          idempotencyKey: call.idempotencyKey,
        },
      );
      toolExecutions.push(outcome);
      if (outcome.status === "failed") {
        return {
          answer:
            "I encountered an issue while processing that action. Let me connect you with a human support agent.",
          citations: [],
          grounded: false,
          escalation: { shouldEscalate: true, reason: "tool_failure" },
          toolExecutions,
          metadata: {
            agentId: agent.id,
            promptVersion: promptVersionLabel,
            model: agent.modelName,
          },
        };
      }
      if (call.name === "request_handover" && outcome.status === "executed") {
        return {
          answer: "I've requested a human support specialist to take over from here.",
          citations: [],
          grounded: false,
          escalation: { shouldEscalate: true, reason: "agent_requested" },
          toolExecutions,
          metadata: {
            agentId: agent.id,
            promptVersion: promptVersionLabel,
            model: agent.modelName,
          },
        };
      }
    }

    if (!this.deps.ragService) {
      return {
        answer: "Agent configuration verified. RAG service is not attached in this runtime.",
        citations: [],
        grounded: false,
        escalation: { shouldEscalate: false },
        toolExecutions,
        metadata: {
          agentId: agent.id,
          promptVersion: promptVersionLabel,
          model: agent.modelName,
        },
      };
    }

    const toneDirective = `Tone: ${agent.tone}. Language: ${agent.language}.`;
    const systemPromptOverride = activePrompt
      ? `${activePrompt.systemPrompt}\n${toneDirective}`
      : `${DEFAULT_SYSTEM_PROMPT}\n${toneDirective}`;

    const ragResult = await this.deps.ragService.answerQuestion({
      organizationId,
      projectId,
      question: input.message,
      topK: agent.ragTopK,
      minScore: agent.ragMinScore,
      model: agent.modelName,
      temperature: agent.temperature,
      systemPromptOverride,
      promptVersion: promptVersionLabel,
      requestId,
    });

    return {
      answer: ragResult.answer,
      citations: ragResult.citations,
      grounded: ragResult.grounded,
      escalation: ragResult.shouldEscalate
        ? { shouldEscalate: true, reason: "insufficient_knowledge" }
        : { shouldEscalate: false },
      toolExecutions,
      metadata: {
        agentId: agent.id,
        promptVersion: promptVersionLabel,
        model: ragResult.metadata.model,
      },
    };
  }
}
