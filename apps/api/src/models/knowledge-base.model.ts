import { Schema, model, type Document, type Types } from "mongoose";
import { DEFAULT_EMBEDDING_DIMENSIONS, DEFAULT_GEMINI_EMBEDDING_MODEL } from "@resolveai/shared";

export type KnowledgeBaseStatus = "active" | "archived";

export interface KnowledgeBaseDocument extends Document<Types.ObjectId> {
  organizationId: Types.ObjectId;
  name: string;
  description?: string;
  embeddingModel: string;
  embeddingDimensions: number;
  indexVersion: number;
  status: KnowledgeBaseStatus;
  createdAt: Date;
  updatedAt: Date;
}

const knowledgeBaseSchema = new Schema<KnowledgeBaseDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    embeddingModel: { type: String, required: true, default: DEFAULT_GEMINI_EMBEDDING_MODEL },
    embeddingDimensions: { type: Number, required: true, default: DEFAULT_EMBEDDING_DIMENSIONS },
    indexVersion: { type: Number, required: true, default: 1 },
    status: { type: String, enum: ["active", "archived"], default: "active", required: true },
  },
  { timestamps: true },
);

knowledgeBaseSchema.index({ organizationId: 1, status: 1 });

export const KnowledgeBaseModel = model<KnowledgeBaseDocument>(
  "KnowledgeBase",
  knowledgeBaseSchema,
);
