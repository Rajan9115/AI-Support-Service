import { Schema, model, type Document, type Types } from "mongoose";

export interface ToolDefinitionDocument extends Document<Types.ObjectId> {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  name: string;
  description: string;
  enabled: boolean;
  requiresApproval: boolean;
  timeoutMs: number;
  allowedEndpoint?: string;
  createdAt: Date;
  updatedAt: Date;
}

const toolDefinitionSchema = new Schema<ToolDefinitionDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    enabled: { type: Boolean, default: true, required: true },
    requiresApproval: { type: Boolean, default: false, required: true },
    timeoutMs: { type: Number, default: 5000, min: 500, max: 30000, required: true },
    allowedEndpoint: { type: String, trim: true },
  },
  { timestamps: true },
);

toolDefinitionSchema.index({ organizationId: 1, projectId: 1, name: 1 }, { unique: true });

export const ToolDefinitionModel = model<ToolDefinitionDocument>(
  "ToolDefinition",
  toolDefinitionSchema,
);
