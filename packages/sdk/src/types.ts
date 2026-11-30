export type ConversationChannel = "widget" | "api" | "sdk" | "playground";

export type ConversationStatus =
  "ai_active" | "handover_requested" | "human_active" | "resolved" | "closed";

export type MessageSenderType = "customer" | "ai" | "human_agent" | "system";

export interface RuntimeCitation {
  chunkId: string;
  documentId: string;
  knowledgeBaseId: string;
  title?: string;
  url?: string;
  snippet: string;
  score: number;
}

export interface RuntimeConversation {
  id: string;
  organizationId: string;
  projectId: string;
  endUserId?: string;
  channel: ConversationChannel;
  status: ConversationStatus;
  handoverReason?: string;
  assignedUserId?: string;
  lastMessageAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RuntimeMessage {
  id: string;
  conversationId: string;
  senderType: MessageSenderType;
  senderId?: string;
  content: string;
  citations?: RuntimeCitation[];
  createdAt: string;
}

export interface CreateSessionInput {
  publicId: string;
  endUserId?: string;
  channel?: ConversationChannel;
  autoAssignToken?: boolean;
}

export interface CreateSessionResponse {
  token: string;
  expiresInSeconds: number;
  project: {
    id: string;
    name: string;
    publicId: string;
  };
}

export interface SendMessageInput {
  conversationId?: string;
  message: string;
  channel?: ConversationChannel;
  idempotencyKey?: string;
}

export interface SendMessageResponse {
  conversation: RuntimeConversation;
  userMessage: RuntimeMessage;
  assistantMessage: RuntimeMessage;
}

export interface RuntimeConversationDetail {
  conversation: RuntimeConversation;
  messages: RuntimeMessage[];
}

export interface SubmitFeedbackInput {
  rating: "positive" | "negative";
  comment?: string;
}

export type RuntimeStreamEvent =
  | { type: "meta"; conversationId: string }
  | { type: "delta"; textDelta: string }
  | {
      type: "done";
      conversation: RuntimeConversation;
      userMessage: RuntimeMessage;
      assistantMessage: RuntimeMessage;
    }
  | { type: "error"; code: string; message: string };

export interface RetryPolicyOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

export interface ResolveAIClientOptions {
  baseUrl: string;
  runtimeToken?: string;
  apiKey?: string;
  timeoutMs?: number;
  retry?: RetryPolicyOptions;
  fetchImpl?: typeof fetch;
}
