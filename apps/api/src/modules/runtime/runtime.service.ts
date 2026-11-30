import type { Logger } from "pino";
import type { WebhookEventPayloadMap, WebhookEventType } from "@resolveai/shared";
import { forbiddenError, notFoundError, validationError } from "../../errors/app-error.js";
import type { MetricsRegistry } from "../../infrastructure/metrics/metrics.js";
import type { ConversationChannel, ConversationFeedback } from "../../models/conversation.model.js";
import type { MessageCitation } from "../../models/message.model.js";
import type {
  AgentRepository,
  ConversationRecord,
  ConversationRepository,
  KnowledgeBaseRepository,
  MessageRecord,
  MessageRepository,
  ProjectKnowledgeBaseRepository,
  ProjectRepository,
  PromptVersionRepository,
  UsageRecordRepository,
} from "../../repositories/types.js";
import type { VectorSearchRepository } from "../../repositories/vector-search.repository.js";
import type { AiMessage, AiProvider } from "../../providers/ai.provider.js";
import { signRuntimeToken } from "../../security/crypto.js";
import { EscalationPolicyService } from "../agents/escalation.service.js";
import {
  DEFAULT_RAG_PROMPT_VERSION,
  INSUFFICIENT_EVIDENCE_MESSAGE,
  RagService,
} from "../rag/rag.service.js";
import type { QuotaService } from "../analytics/quota.service.js";
import type { WebhookDispatcher } from "../webhooks/webhook.service.js";

export interface RuntimeServiceDeps {
  projects: ProjectRepository;
  agents: AgentRepository;
  promptVersions: PromptVersionRepository;
  knowledgeBases: KnowledgeBaseRepository;
  projectKnowledgeBases: ProjectKnowledgeBaseRepository;
  conversations: ConversationRepository;
  messages: MessageRepository;
  usageRecords: UsageRecordRepository;
  vectorSearch?: VectorSearchRepository;
  aiProvider?: AiProvider;
  ragService?: RagService;
  escalationPolicy: EscalationPolicyService;
  sessionSecret: string;
  webhookDispatcher?: WebhookDispatcher;
  quotaService?: QuotaService;
  metrics?: MetricsRegistry;
  logger?: Logger;
}

const RUNTIME_SESSION_TTL_SECONDS = 3600;

export class RuntimeService {
  constructor(private readonly deps: RuntimeServiceDeps) {}

  async createSession(input: {
    publicId: string;
    origin?: string;
    endUserId?: string;
    channel?: ConversationChannel;
  }): Promise<{
    token: string;
    expiresInSeconds: number;
    project: { id: string; name: string; publicId: string };
  }> {
    const project = await this.deps.projects.findByPublicId(input.publicId);
    if (!project || project.status !== "active") {
      throw notFoundError("Project not found or inactive.");
    }

    if (project.allowedOrigins.length > 0) {
      if (!input.origin || !project.allowedOrigins.includes(input.origin)) {
        throw forbiddenError("Origin is not allowed for this project.");
      }
    }

    const token = await signRuntimeToken(
      {
        organizationId: project.organizationId,
        projectId: project.id,
        endUserId: input.endUserId,
      },
      this.deps.sessionSecret,
      RUNTIME_SESSION_TTL_SECONDS,
    );

    return {
      token,
      expiresInSeconds: RUNTIME_SESSION_TTL_SECONDS,
      project: {
        id: project.id,
        name: project.name,
        publicId: project.publicId,
      },
    };
  }

  async sendChatMessage(params: {
    organizationId: string;
    projectId: string;
    endUserId?: string;
    conversationId?: string;
    message: string;
    channel?: ConversationChannel;
    idempotencyKey?: string;
    requestId: string;
  }): Promise<{
    conversation: ConversationRecord;
    userMessage: MessageRecord;
    assistantMessage: MessageRecord;
  }> {
    if (params.conversationId && params.idempotencyKey) {
      const existingUserMsg = await this.deps.messages.findByIdempotencyKey(
        params.organizationId,
        params.projectId,
        params.conversationId,
        params.idempotencyKey,
      );
      if (existingUserMsg) {
        const existingReply = await this.deps.messages.findReplyToMessage(
          params.organizationId,
          params.projectId,
          params.conversationId,
          existingUserMsg.id,
        );
        const existingConversation = existingReply
          ? await this.deps.conversations.findByIdInProject(
              params.organizationId,
              params.projectId,
              params.conversationId,
            )
          : null;
        if (existingReply && existingConversation) {
          return {
            conversation: existingConversation,
            userMessage: existingUserMsg,
            assistantMessage: existingReply,
          };
        }
      }
    }

    if (this.deps.quotaService) {
      await this.deps.quotaService.assertWithinUsageQuota(
        params.organizationId,
        "runtime_message",
        1,
      );
    }

    let conversation: ConversationRecord;
    let conversationStarted = false;
    if (params.conversationId) {
      const existing = await this.deps.conversations.findByIdInProject(
        params.organizationId,
        params.projectId,
        params.conversationId,
      );
      if (!existing) {
        throw notFoundError("Conversation not found.");
      }
      if (existing.status === "closed" || existing.status === "resolved") {
        throw validationError("Conversation is already closed.");
      }
      conversation = existing;
    } else {
      conversation = await this.deps.conversations.create({
        organizationId: params.organizationId,
        projectId: params.projectId,
        endUserId: params.endUserId,
        channel: params.channel ?? "api",
      });
      conversationStarted = true;
    }

    const priorMessages = await this.deps.messages.listByConversationInProject(
      params.organizationId,
      params.projectId,
      conversation.id,
      10,
    );
    const history: AiMessage[] = priorMessages.map((m) => ({
      role: m.senderType === "customer" ? "user" : "assistant",
      content: m.content,
    }));

    const userMessage = await this.deps.messages.create({
      organizationId: params.organizationId,
      projectId: params.projectId,
      conversationId: conversation.id,
      senderType: "customer",
      senderId: params.endUserId,
      content: params.message,
      idempotencyKey: params.idempotencyKey,
    });

    const agent = await this.deps.agents.findByProjectInOrg(
      params.organizationId,
      params.projectId,
    );
    const activePrompt = agent?.activePromptVersionId
      ? await this.deps.promptVersions.findByIdInOrg(
          params.organizationId,
          agent.activePromptVersionId,
        )
      : null;

    const handoverRules = agent?.handoverRules ?? {
      allowCustomerRequest: true,
      minConfidenceScore: 0.65,
      sensitiveKeywords: ["fraud", "chargeback", "legal"],
    };

    const escalation = this.deps.escalationPolicy.evaluateCustomerMessage(
      params.message,
      handoverRules,
    );

    let replyText: string;
    let citations: MessageCitation[] = [];
    let shouldEscalate = escalation.shouldEscalate;
    let escalationReason: string | undefined = escalation.reason;
    let aiMetadata = {
      provider: this.deps.aiProvider?.providerName ?? "system",
      model: agent?.modelName ?? this.deps.aiProvider?.defaultModel ?? "none",
      promptVersion: activePrompt ? `v${activePrompt.version}` : DEFAULT_RAG_PROMPT_VERSION,
      latencyMs: 0,
      inputTokens: 0,
      outputTokens: 0,
    };

    if (escalation.shouldEscalate) {
      replyText =
        "I am connecting you with a human support agent who can assist you with this request.";
    } else if (this.deps.ragService) {
      let ragResult: Awaited<ReturnType<RagService["answerQuestion"]>>;
      try {
        ragResult = await this.deps.ragService.answerQuestion({
          organizationId: params.organizationId,
          projectId: params.projectId,
          question: params.message,
          history,
          topK: agent?.ragTopK,
          minScore: agent?.ragMinScore,
          model: agent?.modelName,
          temperature: agent?.temperature,
          systemPromptOverride: activePrompt?.systemPrompt,
          promptVersion: activePrompt ? `v${activePrompt.version}` : DEFAULT_RAG_PROMPT_VERSION,
          requestId: params.requestId,
        });
      } catch (err) {
        this.deps.metrics?.recordAiProviderError();
        throw err;
      }

      replyText = ragResult.answer;
      citations = ragResult.citations;
      shouldEscalate = ragResult.shouldEscalate;
      escalationReason = ragResult.escalationReason;
      aiMetadata = {
        provider: ragResult.metadata.provider,
        model: ragResult.metadata.model,
        promptVersion: ragResult.metadata.promptVersion,
        latencyMs: ragResult.metadata.aiLatencyMs,
        inputTokens: ragResult.metadata.usage.inputTokens,
        outputTokens: ragResult.metadata.usage.outputTokens,
      };
    } else {
      replyText = INSUFFICIENT_EVIDENCE_MESSAGE;
      shouldEscalate = true;
      escalationReason = "ai_provider_unconfigured";
    }

    const assistantMessage = await this.deps.messages.create({
      organizationId: params.organizationId,
      projectId: params.projectId,
      conversationId: conversation.id,
      senderType: "ai",
      content: replyText,
      citations,
      aiMetadata,
      replyToMessageId: userMessage.id,
    });

    const updatedConversation =
      (await this.deps.conversations.updateByIdInProject(
        params.organizationId,
        params.projectId,
        conversation.id,
        {
          lastMessageAt: assistantMessage.createdAt,
          ...(shouldEscalate
            ? { status: "handover_requested", handoverReason: escalationReason }
            : {}),
        },
      )) ?? conversation;

    const usageIdemBase = params.idempotencyKey ?? userMessage.id;
    await this.recordChatUsage(
      params.organizationId,
      params.projectId,
      usageIdemBase,
      aiMetadata.inputTokens,
      aiMetadata.outputTokens,
    );

    await this.emitChatWebhooks({
      organizationId: params.organizationId,
      projectId: params.projectId,
      conversation: updatedConversation,
      conversationStarted,
      userMessage,
      assistantMessage,
      shouldEscalate,
      escalationReason,
      requestId: params.requestId,
    });

    return {
      conversation: updatedConversation,
      userMessage,
      assistantMessage,
    };
  }

  async *streamChatMessage(params: {
    organizationId: string;
    projectId: string;
    endUserId?: string;
    conversationId?: string;
    message: string;
    channel?: ConversationChannel;
    signal?: AbortSignal;
    requestId: string;
  }): AsyncIterable<
    | { type: "meta"; conversationId: string }
    | { type: "delta"; textDelta: string }
    | {
        type: "done";
        conversation: ConversationRecord;
        userMessage: MessageRecord;
        assistantMessage: MessageRecord;
      }
  > {
    if (this.deps.quotaService) {
      await this.deps.quotaService.assertWithinUsageQuota(
        params.organizationId,
        "runtime_message",
        1,
      );
    }

    let conversation: ConversationRecord;
    let conversationStarted = false;
    if (params.conversationId) {
      const existing = await this.deps.conversations.findByIdInProject(
        params.organizationId,
        params.projectId,
        params.conversationId,
      );
      if (!existing) {
        throw notFoundError("Conversation not found.");
      }
      if (existing.status === "closed" || existing.status === "resolved") {
        throw validationError("Conversation is already closed.");
      }
      conversation = existing;
    } else {
      conversation = await this.deps.conversations.create({
        organizationId: params.organizationId,
        projectId: params.projectId,
        endUserId: params.endUserId,
        channel: params.channel ?? "api",
      });
      conversationStarted = true;
    }

    yield { type: "meta", conversationId: conversation.id };

    const userMessage = await this.deps.messages.create({
      organizationId: params.organizationId,
      projectId: params.projectId,
      conversationId: conversation.id,
      senderType: "customer",
      senderId: params.endUserId,
      content: params.message,
    });

    const agent = await this.deps.agents.findByProjectInOrg(
      params.organizationId,
      params.projectId,
    );
    const activePrompt = agent?.activePromptVersionId
      ? await this.deps.promptVersions.findByIdInOrg(
          params.organizationId,
          agent.activePromptVersionId,
        )
      : null;

    const handoverRules = agent?.handoverRules ?? {
      allowCustomerRequest: true,
      minConfidenceScore: 0.65,
      sensitiveKeywords: ["fraud", "chargeback", "legal"],
    };

    const escalation = this.deps.escalationPolicy.evaluateCustomerMessage(
      params.message,
      handoverRules,
    );

    if (escalation.shouldEscalate || !this.deps.aiProvider || !this.deps.vectorSearch) {
      const fullText = escalation.shouldEscalate
        ? "I am connecting you with a human support agent who can assist you with this request."
        : INSUFFICIENT_EVIDENCE_MESSAGE;
      yield { type: "delta", textDelta: fullText };

      const assistantMessage = await this.deps.messages.create({
        organizationId: params.organizationId,
        projectId: params.projectId,
        conversationId: conversation.id,
        senderType: "ai",
        content: fullText,
        citations: [],
        replyToMessageId: userMessage.id,
      });

      const updatedConversation =
        (await this.deps.conversations.updateByIdInProject(
          params.organizationId,
          params.projectId,
          conversation.id,
          {
            status: "handover_requested",
            handoverReason: escalation.reason ?? "ai_provider_unconfigured",
            lastMessageAt: assistantMessage.createdAt,
          },
        )) ?? conversation;

      await this.recordChatUsage(params.organizationId, params.projectId, userMessage.id, 0, 0);
      await this.emitChatWebhooks({
        organizationId: params.organizationId,
        projectId: params.projectId,
        conversation: updatedConversation,
        conversationStarted,
        userMessage,
        assistantMessage,
        shouldEscalate: true,
        escalationReason: escalation.reason ?? "ai_provider_unconfigured",
        requestId: params.requestId,
      });
      yield {
        type: "done",
        conversation: updatedConversation,
        userMessage,
        assistantMessage,
      };
      return;
    }

    const mappings = await this.deps.projectKnowledgeBases.listByProjectInOrg(
      params.organizationId,
      params.projectId,
    );
    const enabledKbIds = mappings.filter((m) => m.enabled).map((m) => m.knowledgeBaseId);
    const embedResult = await this.deps.aiProvider.embedTexts([params.message]);
    const matches = await this.deps.vectorSearch.searchSimilarChunks({
      organizationId: params.organizationId,
      knowledgeBaseIds: enabledKbIds,
      queryEmbedding: embedResult.embeddings[0] ?? [],
      topK: agent?.ragTopK ?? 5,
      minScore: agent?.ragMinScore ?? 0.65,
    });

    if (matches.length === 0) {
      yield { type: "delta", textDelta: INSUFFICIENT_EVIDENCE_MESSAGE };
      const assistantMessage = await this.deps.messages.create({
        organizationId: params.organizationId,
        projectId: params.projectId,
        conversationId: conversation.id,
        senderType: "ai",
        content: INSUFFICIENT_EVIDENCE_MESSAGE,
        citations: [],
        replyToMessageId: userMessage.id,
      });
      const updatedConversation =
        (await this.deps.conversations.updateByIdInProject(
          params.organizationId,
          params.projectId,
          conversation.id,
          {
            status: "handover_requested",
            handoverReason: "insufficient_knowledge",
            lastMessageAt: assistantMessage.createdAt,
          },
        )) ?? conversation;
      await this.recordChatUsage(params.organizationId, params.projectId, userMessage.id, 0, 0);
      await this.emitChatWebhooks({
        organizationId: params.organizationId,
        projectId: params.projectId,
        conversation: updatedConversation,
        conversationStarted,
        userMessage,
        assistantMessage,
        shouldEscalate: true,
        escalationReason: "insufficient_knowledge",
        requestId: params.requestId,
      });
      yield {
        type: "done",
        conversation: updatedConversation,
        userMessage,
        assistantMessage,
      };
      return;
    }

    const contextText = matches.map((m, idx) => `[Source ${idx + 1}]\n${m.content}`).join("\n\n");
    const systemInstruction = `${activePrompt?.systemPrompt ?? "Answer strictly using <knowledge_context>."}\n\n<knowledge_context>\n${contextText}\n</knowledge_context>`;

    let accumulated = "";
    for await (const chunk of this.deps.aiProvider.streamText({
      systemInstruction,
      messages: [{ role: "user", content: params.message }],
      model: agent?.modelName,
      temperature: agent?.temperature ?? 0.2,
    })) {
      if (params.signal?.aborted) {
        return;
      }
      if (chunk.textDelta) {
        accumulated += chunk.textDelta;
        yield { type: "delta", textDelta: chunk.textDelta };
      }
    }

    const citations: MessageCitation[] = matches.map((m) => ({
      chunkId: m.chunkId,
      documentId: m.documentId,
      knowledgeBaseId: m.knowledgeBaseId,
      title: m.metadata.title,
      url: m.metadata.url,
      snippet: m.content.slice(0, 200),
      score: Math.round(m.score * 10000) / 10000,
    }));

    const assistantMessage = await this.deps.messages.create({
      organizationId: params.organizationId,
      projectId: params.projectId,
      conversationId: conversation.id,
      senderType: "ai",
      content: accumulated,
      citations,
      replyToMessageId: userMessage.id,
    });

    const updatedConversation =
      (await this.deps.conversations.updateByIdInProject(
        params.organizationId,
        params.projectId,
        conversation.id,
        { lastMessageAt: assistantMessage.createdAt },
      )) ?? conversation;

    await this.recordChatUsage(params.organizationId, params.projectId, userMessage.id, 0, 0);
    await this.emitChatWebhooks({
      organizationId: params.organizationId,
      projectId: params.projectId,
      conversation: updatedConversation,
      conversationStarted,
      userMessage,
      assistantMessage,
      shouldEscalate: false,
      requestId: params.requestId,
    });

    yield {
      type: "done",
      conversation: updatedConversation,
      userMessage,
      assistantMessage,
    };
  }

  async getConversation(
    organizationId: string,
    projectId: string,
    conversationId: string,
  ): Promise<{ conversation: ConversationRecord; messages: MessageRecord[] }> {
    const conversation = await this.deps.conversations.findByIdInProject(
      organizationId,
      projectId,
      conversationId,
    );
    if (!conversation) {
      throw notFoundError("Conversation not found.");
    }
    const messages = await this.deps.messages.listByConversationInProject(
      organizationId,
      projectId,
      conversationId,
    );
    return { conversation, messages };
  }

  async submitFeedback(
    organizationId: string,
    projectId: string,
    conversationId: string,
    input: { rating: ConversationFeedback["rating"]; comment?: string },
  ): Promise<ConversationRecord> {
    const updated = await this.deps.conversations.updateByIdInProject(
      organizationId,
      projectId,
      conversationId,
      {
        feedback: {
          rating: input.rating,
          comment: input.comment,
          submittedAt: new Date(),
        },
      },
    );
    if (!updated) {
      throw notFoundError("Conversation not found.");
    }
    await this.emitWebhook(
      organizationId,
      projectId,
      "feedback.submitted",
      `evt_feedback_${conversationId}_${updated.updatedAt.getTime()}`,
      {
        conversationId,
        rating: input.rating,
        comment: input.comment,
      },
      "runtime-feedback",
    );
    return updated;
  }

  async endConversation(
    organizationId: string,
    projectId: string,
    conversationId: string,
  ): Promise<ConversationRecord> {
    const updated = await this.deps.conversations.updateByIdInProject(
      organizationId,
      projectId,
      conversationId,
      {
        status: "closed",
        endedAt: new Date(),
      },
    );
    if (!updated) {
      throw notFoundError("Conversation not found.");
    }
    await this.emitWebhook(
      organizationId,
      projectId,
      "conversation.closed",
      `evt_conv_closed_${conversationId}`,
      { conversationId },
      "runtime-end",
    );
    return updated;
  }

  private async emitChatWebhooks(params: {
    organizationId: string;
    projectId: string;
    conversation: ConversationRecord;
    conversationStarted: boolean;
    userMessage: MessageRecord;
    assistantMessage: MessageRecord;
    shouldEscalate: boolean;
    escalationReason?: string;
    requestId: string;
  }): Promise<void> {
    if (!this.deps.webhookDispatcher) {
      return;
    }
    if (params.conversationStarted) {
      await this.emitWebhook(
        params.organizationId,
        params.projectId,
        "conversation.started",
        `evt_conv_start_${params.conversation.id}`,
        {
          conversationId: params.conversation.id,
          channel: params.conversation.channel,
          endUserId: params.conversation.endUserId,
        },
        params.requestId,
      );
    }

    for (const msg of [params.userMessage, params.assistantMessage]) {
      await this.emitWebhook(
        params.organizationId,
        params.projectId,
        "message.created",
        `evt_msg_${msg.id}`,
        {
          conversationId: params.conversation.id,
          messageId: msg.id,
          senderType: msg.senderType,
          content: msg.content,
        },
        params.requestId,
      );
    }

    if (params.shouldEscalate) {
      await this.emitWebhook(
        params.organizationId,
        params.projectId,
        "conversation.handover_requested",
        `evt_handover_${params.conversation.id}_${params.assistantMessage.id}`,
        {
          conversationId: params.conversation.id,
          reason: params.escalationReason,
          assignedUserId: params.conversation.assignedUserId,
        },
        params.requestId,
      );
    }
  }

  private async emitWebhook<TType extends WebhookEventType>(
    organizationId: string,
    projectId: string,
    eventType: TType,
    eventId: string,
    data: WebhookEventPayloadMap[TType],
    requestId: string,
  ): Promise<void> {
    if (!this.deps.webhookDispatcher) {
      return;
    }
    try {
      await this.deps.webhookDispatcher.dispatchEvent({
        organizationId,
        projectId,
        eventType,
        eventId,
        data,
        requestId,
      });
    } catch (err) {
      this.deps.logger?.warn({ err, eventType, projectId }, "Failed to dispatch webhook event");
    }
  }

  private async recordChatUsage(
    organizationId: string,
    projectId: string,
    idempotencyKey: string,
    inputTokens: number,
    outputTokens: number,
  ): Promise<void> {
    await this.deps.usageRecords.recordIdempotent({
      organizationId,
      projectId,
      metricType: "runtime_message",
      quantity: 1,
      idempotencyKey,
    });
    if (inputTokens > 0) {
      await this.deps.usageRecords.recordIdempotent({
        organizationId,
        projectId,
        metricType: "ai_input_tokens",
        quantity: inputTokens,
        idempotencyKey,
      });
    }
    if (outputTokens > 0) {
      await this.deps.usageRecords.recordIdempotent({
        organizationId,
        projectId,
        metricType: "ai_output_tokens",
        quantity: outputTokens,
        idempotencyKey,
      });
    }
  }
}
