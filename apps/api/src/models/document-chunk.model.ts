import { Schema, model, type Document, type Types } from "mongoose";

export interface ChunkMetadata {
  page?: number;
  section?: string;
  url?: string;
  title?: string;
}

export interface DocumentChunkDocument extends Document<Types.ObjectId> {
  organizationId: Types.ObjectId;
  knowledgeBaseId: Types.ObjectId;
  documentId: Types.ObjectId;
  version: number;
  chunkIndex: number;
  content: string;
  tokenCount: number;
  embedding: number[];
  embeddingModel: string;
  metadata: ChunkMetadata;
  createdAt: Date;
  updatedAt: Date;
}

const documentChunkSchema = new Schema<DocumentChunkDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    knowledgeBaseId: { type: Schema.Types.ObjectId, ref: "KnowledgeBase", required: true },
    documentId: { type: Schema.Types.ObjectId, ref: "Document", required: true },
    version: { type: Number, required: true },
    chunkIndex: { type: Number, required: true },
    content: { type: String, required: true },
    tokenCount: { type: Number, required: true },
    embedding: { type: [Number], default: [] },
    embeddingModel: { type: String, required: true },
    metadata: {
      page: { type: Number },
      section: { type: String },
      url: { type: String },
      title: { type: String },
    },
  },
  { timestamps: true },
);

documentChunkSchema.index({ documentId: 1, version: 1, chunkIndex: 1 }, { unique: true });
documentChunkSchema.index({ organizationId: 1, knowledgeBaseId: 1, documentId: 1, version: 1 });

export const DocumentChunkModel = model<DocumentChunkDocument>(
  "DocumentChunk",
  documentChunkSchema,
);
