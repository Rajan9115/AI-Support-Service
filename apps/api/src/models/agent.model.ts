import { Schema, model, type Document, type Types } from "mongoose";
import { DEFAULT_GEMINI_MODEL } from "@resolveai/shared";

export type AgentTone = "professional" | "friendly" | "concise" | "empathetic";

export interface HandoverRules {
  allowCustomerRequest: boolean;
  minConfidenceScore: number;
  sensitiveKeywords: string[];
}

export interface AgentDocument extends Document<Types.ObjectId> {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  name: string;
  activePromptVersionId?: Types.ObjectId;
  modelName: string;
  temperature: number;
  maxTokens: number;
  ragTopK: number;
  ragMinScore: number;
  tone: AgentTone;
  language: string;
  enabledTools: string[];
  handoverRules: HandoverRules;
  createdAt: Date;
  updatedAt: Date;
}

const agentSchema = new Schema<AgentDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    name: { type: String, required: true, trim: true },
    activePromptVersionId: { type: Schema.Types.ObjectId, ref: "PromptVersion" },
    modelName: { type: String, required: true, default: DEFAULT_GEMINI_MODEL },
    temperature: { type: Number, required: true, default: 0.2, min: 0, max: 1 },
    maxTokens: { type: Number, required: true, default: 1024, min: 64, max: 4096 },
    ragTopK: { type: Number, required: true, default: 5, min: 1, max: 20 },
    ragMinScore: { type: Number, required: true, default: 0.65, min: 0, max: 1 },
    tone: {
      type: String,
      enum: ["professional", "friendly", "concise", "empathetic"],
      default: "professional",
      required: true,
    },
    language: { type: String, required: true, default: "en" },
    enabledTools: { type: [String], default: ["knowledge_search", "request_handover"] },
    handoverRules: {
      allowCustomerRequest: { type: Boolean, default: true, required: true },
      minConfidenceScore: { type: Number, default: 0.65, required: true },
      sensitiveKeywords: { type: [String], default: ["fraud", "chargeback", "legal", "lawyer"] },
    },
  },
  { timestamps: true },
);

agentSchema.index({ organizationId: 1, projectId: 1 }, { unique: true });

export const AgentModel = model<AgentDocument>("Agent", agentSchema);
