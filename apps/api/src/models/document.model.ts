import { Schema, model, type Document, type Types } from "mongoose";

export type DocumentSourceType = "file" | "website" | "faq" | "api";
export type DocumentLifecycleStatus = "pending" | "processing" | "completed" | "failed" | "deleted";

export interface KnowledgeDocument extends Document<Types.ObjectId> {
  organizationId: Types.ObjectId;
  knowledgeBaseId: Types.ObjectId;
  sourceType: DocumentSourceType;
  title: string;
  sourceUri?: string;
  mimeType?: string;
  sizeBytes?: number;
  content?: string;
  contentHash: string;
  version: number;
  status: DocumentLifecycleStatus;
  errorCode?: string;
  errorMessage?: string;
  chunkCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const documentSchema = new Schema<KnowledgeDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    knowledgeBaseId: { type: Schema.Types.ObjectId, ref: "KnowledgeBase", required: true },
    sourceType: {
      type: String,
      enum: ["file", "website", "faq", "api"],
      required: true,
    },
    title: { type: String, required: true, trim: true },
    sourceUri: { type: String },
    mimeType: { type: String },
    sizeBytes: { type: Number },
    content: { type: String },
    contentHash: { type: String, required: true },
    version: { type: Number, required: true, default: 1 },
    status: {
      type: String,
      enum: ["pending", "processing", "completed", "failed", "deleted"],
      default: "pending",
      required: true,
    },
    errorCode: { type: String },
    errorMessage: { type: String },
    chunkCount: { type: Number, required: true, default: 0 },
  },
  { timestamps: true },
);

documentSchema.index({ organizationId: 1, knowledgeBaseId: 1, status: 1, updatedAt: -1 });

export const DocumentModel = model<KnowledgeDocument>("Document", documentSchema);
