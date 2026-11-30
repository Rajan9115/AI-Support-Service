import { Schema, model, type Document, type Types } from "mongoose";
import type { ExternalIntegrationAuthType, ExternalIntegrationMethod } from "@resolveai/shared";

export interface ExternalIntegrationDocument extends Document<Types.ObjectId> {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  name: string;
  description: string;
  baseUrl: string;
  allowedPaths: string[];
  method: ExternalIntegrationMethod;
  timeoutMs: number;
  maxResponseBytes: number;
  authType: ExternalIntegrationAuthType;
  authHeaderName?: string;
  encryptedSecret?: string;
  secretHint?: string;
  enabled: boolean;
  requiresApproval: boolean;
  createdByUserId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const externalIntegrationSchema = new Schema<ExternalIntegrationDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    baseUrl: { type: String, required: true, trim: true },
    allowedPaths: { type: [String], required: true, default: [] },
    method: { type: String, enum: ["GET", "POST"], required: true, default: "POST" },
    timeoutMs: { type: Number, required: true, default: 5000, min: 500, max: 15000 },
    maxResponseBytes: {
      type: Number,
      required: true,
      default: 256 * 1024,
      min: 1024,
      max: 1024 * 1024,
    },
    authType: {
      type: String,
      enum: ["none", "bearer", "header"],
      required: true,
      default: "none",
    },
    authHeaderName: { type: String, trim: true },
    encryptedSecret: { type: String },
    secretHint: { type: String, trim: true },
    enabled: { type: Boolean, required: true, default: true },
    requiresApproval: { type: Boolean, required: true, default: false },
    createdByUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

externalIntegrationSchema.index({ organizationId: 1, projectId: 1, name: 1 }, { unique: true });

export const ExternalIntegrationModel = model<ExternalIntegrationDocument>(
  "ExternalIntegration",
  externalIntegrationSchema,
);
