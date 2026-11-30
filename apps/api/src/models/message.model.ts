import { Schema, model, type Document, type Types } from "mongoose";

export type MessageSenderType = "customer" | "ai" | "human_agent" | "system";

export interface MessageCitation {
  chunkId: string;
  documentId: string;
  knowledgeBaseId: string;
  title?: string;
  url?: string;
  snippet: string;
  score: number;
}

export interface MessageAiMetadata {
  provider: string;
  model: string;
  promptVersion: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
}

export interface MessageDocument extends Document<Types.ObjectId> {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  conversationId: Types.ObjectId;
  senderType: MessageSenderType;
  senderId?: string;
  content: string;
  citations: MessageCitation[];
  aiMetadata?: MessageAiMetadata;
  idempotencyKey?: string;
  replyToMessageId?: Types.ObjectId;
  createdAt: Date;
}

const messageSchema = new Schema<MessageDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true },
    senderType: {
      type: String,
      enum: ["customer", "ai", "human_agent", "system"],
      required: true,
    },
    senderId: { type: String },
    content: { type: String, required: true },
    citations: {
      type: [
        {
          chunkId: { type: String, required: true },
          documentId: { type: String, required: true },
          knowledgeBaseId: { type: String, required: true },
          title: { type: String },
          url: { type: String },
          snippet: { type: String, required: true },
          score: { type: Number, required: true },
        },
      ],
      default: [],
    },
    aiMetadata: {
      provider: { type: String },
      model: { type: String },
      promptVersion: { type: String },
      latencyMs: { type: Number },
      inputTokens: { type: Number },
      outputTokens: { type: Number },
    },
    idempotencyKey: { type: String },
    replyToMessageId: { type: Schema.Types.ObjectId, ref: "Message" },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

messageSchema.index({ conversationId: 1, createdAt: 1 });
messageSchema.index({ conversationId: 1, idempotencyKey: 1 }, { unique: true, sparse: true });

export const MessageModel = model<MessageDocument>("Message", messageSchema);
