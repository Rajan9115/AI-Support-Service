import { notFoundError, validationError } from "../../errors/app-error.js";
import type { RealtimeEmitter } from "../../infrastructure/realtime/socket.js";
import type { ConversationStatus } from "../../models/conversation.model.js";
import type { TicketPriority, TicketStatus } from "../../models/ticket.model.js";
import type {
  AuditLogRepository,
  ConversationRecord,
  ConversationRepository,
  MessageRecord,
  MessageRepository,
  OrganizationRepository,
  TicketRecord,
  TicketRepository,
} from "../../repositories/types.js";

export interface SupportServiceDeps {
  conversations: ConversationRepository;
  messages: MessageRepository;
  tickets: TicketRepository;
  organizations: OrganizationRepository;
  auditLogs: AuditLogRepository;
  realtime: RealtimeEmitter;
}

export class SupportService {
  constructor(private readonly deps: SupportServiceDeps) {}

  async listConversations(
    organizationId: string,
    filter: { projectId?: string; status?: ConversationStatus; offset?: number; limit?: number },
  ): Promise<ConversationRecord[]> {
    return this.deps.conversations.listByOrg(organizationId, filter);
  }

  async getConversationDetail(
    organizationId: string,
    conversationId: string,
  ): Promise<{ conversation: ConversationRecord; messages: MessageRecord[] }> {
    const conversation = await this.deps.conversations.findByIdInOrg(
      organizationId,
      conversationId,
    );
    if (!conversation) {
      throw notFoundError("Conversation not found.");
    }
    const messages = await this.deps.messages.listByConversationInProject(
      organizationId,
      conversation.projectId,
      conversation.id,
      200,
    );
    return { conversation, messages };
  }

  async handoverConversation(
    organizationId: string,
    conversationId: string,
    actorId: string,
    input: { reason?: string; assignToUserId?: string; createTicketTitle?: string },
    requestId: string,
  ): Promise<{ conversation: ConversationRecord; ticket?: TicketRecord }> {
    const conversation = await this.deps.conversations.findByIdInOrg(
      organizationId,
      conversationId,
    );
    if (!conversation) {
      throw notFoundError("Conversation not found.");
    }

    if (input.assignToUserId) {
      const member = await this.deps.organizations.findMember(organizationId, input.assignToUserId);
      if (!member || member.status !== "active") {
        throw notFoundError("Assignee is not an active member of this organization.");
      }
    }

    const nextStatus: ConversationStatus = input.assignToUserId
      ? "human_active"
      : "handover_requested";

    const updated = await this.deps.conversations.updateByIdInProject(
      organizationId,
      conversation.projectId,
      conversation.id,
      {
        status: nextStatus,
        handoverReason: input.reason ?? conversation.handoverReason ?? "operator_handover",
        assignedUserId: input.assignToUserId ?? actorId,
      },
    );

    if (!updated) {
      throw notFoundError("Conversation not found.");
    }

    let ticket: TicketRecord | undefined;
    if (input.createTicketTitle) {
      ticket = await this.deps.tickets.create({
        organizationId,
        projectId: conversation.projectId,
        conversationId: conversation.id,
        title: input.createTicketTitle,
        priority: "medium",
        assignedUserId: input.assignToUserId ?? actorId,
      });
    }

    this.deps.realtime.emitConversationUpdated({
      organizationId,
      projectId: updated.projectId,
      conversationId: updated.id,
      status: updated.status,
    });

    await this.deps.auditLogs.record({
      organizationId,
      projectId: updated.projectId,
      actorType: "user",
      actorId,
      action: "conversation.handover",
      resourceType: "conversation",
      resourceId: updated.id,
      metadata: { status: updated.status, ticketId: ticket?.id },
      requestId,
    });

    return { conversation: updated, ticket };
  }

  async sendHumanReply(
    organizationId: string,
    conversationId: string,
    actorId: string,
    content: string,
    requestId: string,
  ): Promise<{ conversation: ConversationRecord; message: MessageRecord }> {
    const conversation = await this.deps.conversations.findByIdInOrg(
      organizationId,
      conversationId,
    );
    if (!conversation) {
      throw notFoundError("Conversation not found.");
    }
    if (conversation.status === "closed") {
      throw validationError("Cannot reply to a closed conversation.");
    }

    const message = await this.deps.messages.create({
      organizationId,
      projectId: conversation.projectId,
      conversationId: conversation.id,
      senderType: "human_agent",
      senderId: actorId,
      content,
    });

    const updated =
      (await this.deps.conversations.updateByIdInProject(
        organizationId,
        conversation.projectId,
        conversation.id,
        {
          status: "human_active",
          assignedUserId: conversation.assignedUserId ?? actorId,
          lastMessageAt: message.createdAt,
        },
      )) ?? conversation;

    this.deps.realtime.emitNewMessage({
      organizationId,
      projectId: updated.projectId,
      conversationId: updated.id,
      messageId: message.id,
      senderType: message.senderType,
      content: message.content,
      createdAt: message.createdAt,
    });

    await this.deps.auditLogs.record({
      organizationId,
      projectId: updated.projectId,
      actorType: "user",
      actorId,
      action: "conversation.human_reply",
      resourceType: "message",
      resourceId: message.id,
      requestId,
    });

    return { conversation: updated, message };
  }

  async resolveConversation(
    organizationId: string,
    conversationId: string,
    actorId: string,
    requestId: string,
  ): Promise<ConversationRecord> {
    const conversation = await this.deps.conversations.findByIdInOrg(
      organizationId,
      conversationId,
    );
    if (!conversation) {
      throw notFoundError("Conversation not found.");
    }

    const updated = await this.deps.conversations.updateByIdInProject(
      organizationId,
      conversation.projectId,
      conversation.id,
      { status: "resolved", endedAt: new Date() },
    );

    if (!updated) {
      throw notFoundError("Conversation not found.");
    }

    this.deps.realtime.emitConversationUpdated({
      organizationId,
      projectId: updated.projectId,
      conversationId: updated.id,
      status: updated.status,
    });

    await this.deps.auditLogs.record({
      organizationId,
      projectId: updated.projectId,
      actorType: "user",
      actorId,
      action: "conversation.resolved",
      resourceType: "conversation",
      resourceId: updated.id,
      requestId,
    });

    return updated;
  }

  async createTicket(
    organizationId: string,
    actorId: string,
    input: { conversationId: string; title: string; priority?: TicketPriority },
    requestId: string,
  ): Promise<TicketRecord> {
    const conversation = await this.deps.conversations.findByIdInOrg(
      organizationId,
      input.conversationId,
    );
    if (!conversation) {
      throw notFoundError("Conversation not found.");
    }

    const ticket = await this.deps.tickets.create({
      organizationId,
      projectId: conversation.projectId,
      conversationId: conversation.id,
      title: input.title,
      priority: input.priority ?? "medium",
    });

    await this.deps.auditLogs.record({
      organizationId,
      projectId: ticket.projectId,
      actorType: "user",
      actorId,
      action: "ticket.created",
      resourceType: "ticket",
      resourceId: ticket.id,
      requestId,
    });

    return ticket;
  }

  async listTickets(
    organizationId: string,
    filter: {
      projectId?: string;
      status?: TicketStatus;
      priority?: TicketPriority;
      offset?: number;
      limit?: number;
    },
  ): Promise<TicketRecord[]> {
    return this.deps.tickets.listByOrg(organizationId, filter);
  }

  async getTicket(organizationId: string, ticketId: string): Promise<TicketRecord> {
    const ticket = await this.deps.tickets.findByIdInOrg(organizationId, ticketId);
    if (!ticket) {
      throw notFoundError("Ticket not found.");
    }
    return ticket;
  }

  async updateTicket(
    organizationId: string,
    ticketId: string,
    actorId: string,
    input: { title?: string; status?: TicketStatus; priority?: TicketPriority },
    requestId: string,
  ): Promise<TicketRecord> {
    const updated = await this.deps.tickets.updateByIdInOrg(organizationId, ticketId, input);
    if (!updated) {
      throw notFoundError("Ticket not found.");
    }

    await this.deps.auditLogs.record({
      organizationId,
      projectId: updated.projectId,
      actorType: "user",
      actorId,
      action: "ticket.updated",
      resourceType: "ticket",
      resourceId: updated.id,
      requestId,
    });

    return updated;
  }

  async assignTicket(
    organizationId: string,
    ticketId: string,
    actorId: string,
    assignedUserId: string,
    requestId: string,
  ): Promise<TicketRecord> {
    const member = await this.deps.organizations.findMember(organizationId, assignedUserId);
    if (!member || member.status !== "active") {
      throw notFoundError("Assignee is not an active member of this organization.");
    }

    const updated = await this.deps.tickets.updateByIdInOrg(organizationId, ticketId, {
      assignedUserId,
      status: "in_progress",
    });
    if (!updated) {
      throw notFoundError("Ticket not found.");
    }

    await this.deps.auditLogs.record({
      organizationId,
      projectId: updated.projectId,
      actorType: "user",
      actorId,
      action: "ticket.assigned",
      resourceType: "ticket",
      resourceId: updated.id,
      metadata: { assignedUserId },
      requestId,
    });

    return updated;
  }
}
