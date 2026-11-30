export const WEBHOOK_EVENT_TYPES = [
  "conversation.started",
  "message.created",
  "conversation.handover_requested",
  "conversation.resolved",
  "conversation.closed",
  "ticket.created",
  "ticket.updated",
  "feedback.submitted",
  "webhook.test",
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

export type WebhookDeliveryStatus = "pending" | "delivered" | "failed" | "dead_letter";

export interface WebhookEventPayloadMap {
  "conversation.started": {
    conversationId: string;
    channel: string;
    endUserId?: string;
  };
  "message.created": {
    conversationId: string;
    messageId: string;
    senderType: "customer" | "ai" | "human_agent" | "system";
    content: string;
  };
  "conversation.handover_requested": {
    conversationId: string;
    reason?: string;
    assignedUserId?: string;
  };
  "conversation.resolved": {
    conversationId: string;
    resolvedByUserId?: string;
  };
  "conversation.closed": {
    conversationId: string;
  };
  "ticket.created": {
    ticketId: string;
    conversationId: string;
    title: string;
    priority: "low" | "medium" | "high" | "urgent";
    status: "open" | "in_progress" | "resolved" | "closed";
  };
  "ticket.updated": {
    ticketId: string;
    conversationId: string;
    status: "open" | "in_progress" | "resolved" | "closed";
    priority: "low" | "medium" | "high" | "urgent";
    assignedUserId?: string;
  };
  "feedback.submitted": {
    conversationId: string;
    rating: "positive" | "negative";
    comment?: string;
  };
  "webhook.test": {
    message: string;
    webhookId: string;
  };
}

export interface WebhookEventEnvelope<TType extends WebhookEventType = WebhookEventType> {
  id: string;
  type: TType;
  createdAt: string;
  organizationId: string;
  projectId: string;
  data: WebhookEventPayloadMap[TType];
}

export type ExternalIntegrationMethod = "GET" | "POST";
export type ExternalIntegrationAuthType = "none" | "bearer" | "header";

export function isWebhookEventType(value: string): value is WebhookEventType {
  return (WEBHOOK_EVENT_TYPES as readonly string[]).includes(value);
}
