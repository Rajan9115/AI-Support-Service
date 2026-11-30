import { Schema, model, type Document, type Types } from "mongoose";
import type { WebhookDeliveryStatus, WebhookEventType } from "@resolveai/shared";

export interface WebhookDocument extends Document<Types.ObjectId> {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  url: string;
  description?: string;
  events: WebhookEventType[];
  secretPrefix: string;
  secretHash: string;
  encryptedSecret: string;
  enabled: boolean;
  createdByUserId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const webhookSchema = new Schema<WebhookDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    url: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    events: { type: [String], required: true, default: [] },
    secretPrefix: { type: String, required: true, trim: true },
    secretHash: { type: String, required: true },
    encryptedSecret: { type: String, required: true },
    enabled: { type: Boolean, required: true, default: true },
    createdByUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

webhookSchema.index({ organizationId: 1, projectId: 1, enabled: 1 });

export const WebhookModel = model<WebhookDocument>("Webhook", webhookSchema);

export interface WebhookDeliveryDocument extends Document<Types.ObjectId> {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  webhookId: Types.ObjectId;
  eventId: string;
  eventType: WebhookEventType;
  payload: Record<string, unknown>;
  status: WebhookDeliveryStatus;
  attemptCount: number;
  maxAttempts: number;
  nextAttemptAt?: Date;
  lastHttpStatus?: number;
  lastError?: string;
  responseSnippet?: string;
  deliveredAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const webhookDeliverySchema = new Schema<WebhookDeliveryDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    webhookId: { type: Schema.Types.ObjectId, ref: "Webhook", required: true },
    eventId: { type: String, required: true, trim: true },
    eventType: { type: String, required: true, trim: true },
    payload: { type: Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ["pending", "delivered", "failed", "dead_letter"],
      required: true,
      default: "pending",
    },
    attemptCount: { type: Number, required: true, default: 0 },
    maxAttempts: { type: Number, required: true, default: 4 },
    nextAttemptAt: { type: Date },
    lastHttpStatus: { type: Number },
    lastError: { type: String },
    responseSnippet: { type: String },
    deliveredAt: { type: Date },
  },
  { timestamps: true },
);

webhookDeliverySchema.index({ webhookId: 1, eventId: 1 }, { unique: true });
webhookDeliverySchema.index({ organizationId: 1, webhookId: 1, createdAt: -1 });

export const WebhookDeliveryModel = model<WebhookDeliveryDocument>(
  "WebhookDelivery",
  webhookDeliverySchema,
);
