import { Types } from "mongoose";
import { DocumentChunkModel } from "../models/document-chunk.model.js";
import type { ChunkMetadata } from "../models/document-chunk.model.js";

export const ATLAS_VECTOR_INDEX_NAME = "document_chunks_vector_index";

export const ATLAS_VECTOR_INDEX_DEFINITION = {
  name: ATLAS_VECTOR_INDEX_NAME,
  type: "vectorSearch",
  definition: {
    fields: [
      {
        type: "vector",
        path: "embedding",
        numDimensions: 768,
        similarity: "cosine",
      },
      { type: "filter", path: "organizationId" },
      { type: "filter", path: "knowledgeBaseId" },
      { type: "filter", path: "version" },
    ],
  },
} as const;

export interface VectorSearchParams {
  organizationId: string;
  knowledgeBaseIds: string[];
  queryEmbedding: number[];
  topK: number;
  minScore: number;
}

export interface VectorSearchMatch {
  chunkId: string;
  documentId: string;
  knowledgeBaseId: string;
  content: string;
  metadata: ChunkMetadata;
  score: number;
}

export interface VectorSearchRepository {
  searchSimilarChunks(params: VectorSearchParams): Promise<VectorSearchMatch[]>;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export class MongooseVectorSearchRepository implements VectorSearchRepository {
  async searchSimilarChunks(params: VectorSearchParams): Promise<VectorSearchMatch[]> {
    if (params.knowledgeBaseIds.length === 0 || params.topK <= 0) {
      return [];
    }

    const orgObjectId = new Types.ObjectId(params.organizationId);
    const kbObjectIds = params.knowledgeBaseIds.map((id) => new Types.ObjectId(id));
    const numCandidates = Math.max(params.topK * 10, 50);

    const results = await DocumentChunkModel.aggregate<{
      _id: Types.ObjectId;
      documentId: Types.ObjectId;
      knowledgeBaseId: Types.ObjectId;
      content: string;
      metadata: ChunkMetadata;
      score: number;
    }>([
      {
        $vectorSearch: {
          index: ATLAS_VECTOR_INDEX_NAME,
          path: "embedding",
          queryVector: params.queryEmbedding,
          numCandidates,
          limit: params.topK,
          filter: {
            organizationId: orgObjectId,
            knowledgeBaseId: { $in: kbObjectIds },
          },
        },
      },
      {
        $project: {
          _id: 1,
          documentId: 1,
          knowledgeBaseId: 1,
          content: 1,
          metadata: 1,
          score: { $meta: "vectorSearchScore" },
        },
      },
      {
        $match: {
          score: { $gte: params.minScore },
        },
      },
    ]);

    return results.map((r) => ({
      chunkId: r._id.toString(),
      documentId: r.documentId.toString(),
      knowledgeBaseId: r.knowledgeBaseId.toString(),
      content: r.content,
      metadata: r.metadata ?? {},
      score: r.score,
    }));
  }
}
