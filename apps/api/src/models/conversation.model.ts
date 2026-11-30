import { Schema, model, type Document, type Types } from "mongoose";

export type ConversationChannel = "widget" | "api" | "sdk" | "playground";
export type ConversationStatus =
  | "ai_active"
  | "handover_requested"
  | "human_active"
  | "resolved"
  | "closed";

export interface ConversationFeedback {
  rating: "positive" | "negative";
  comment?: string;
  submittedAt: Date;
}

export interface ConversationDocument extends Document<Types.ObjectId> {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  endUserId?: string;
  channel: ConversationChannel;
  status: ConversationStatus;
  handoverReason?: string;
  assignedUserId?: Types.ObjectId;
  feedback?: ConversationFeedback;
  lastMessageAt: Date;
  endedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const conversationSchema = new Schema<ConversationDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    endUserId: { type: String, trim: true },
    channel: {
      type: String,
      enum: ["widget", "api", "sdk", "playground"],
      default: "api",
      required: true,
    },
    status: {
      type: String,
      enum: ["ai_active", "handover_requested", "human_active", "resolved", "closed"],
      default: "ai_active",
      required: true,
    },
    handoverReason: { type: String },
    assignedUserId: { type: Schema.Types.ObjectId, ref: "User" },
    feedback: {
      rating: { type: String, enum: ["positive", "negative"] },
      comment: { type: String },
      submittedAt: { type: Date },
    },
    lastMessageAt: { type: Date, default: () => new Date(), required: true },
    endedAt: { type: Date },
  },
  { timestamps: true },
);

conversationSchema.index({ organizationId: 1, projectId: 1, status: 1, updatedAt: -1 });

export const ConversationModel = model<ConversationDocument>("Conversation", conversationSchema);
