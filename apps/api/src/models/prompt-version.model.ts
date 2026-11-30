import { Schema, model, type Document, type Types } from "mongoose";

export interface PromptVersionDocument extends Document<Types.ObjectId> {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  agentId: Types.ObjectId;
  version: number;
  systemPrompt: string;
  createdByUserId: Types.ObjectId;
  createdAt: Date;
}

const promptVersionSchema = new Schema<PromptVersionDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    agentId: { type: Schema.Types.ObjectId, ref: "Agent", required: true },
    version: { type: Number, required: true },
    systemPrompt: { type: String, required: true },
    createdByUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

promptVersionSchema.index({ organizationId: 1, agentId: 1, version: 1 }, { unique: true });

export const PromptVersionModel = model<PromptVersionDocument>(
  "PromptVersion",
  promptVersionSchema,
);
