import type { Logger } from "pino";
import { AppError } from "../../errors/app-error.js";
import type { MetricsRegistry } from "../../infrastructure/metrics/metrics.js";
import type { ObjectStorageAdapter } from "../../infrastructure/storage/object-storage.js";
import type { EmbeddingProvider } from "../../providers/embedding.provider.js";
import type {
  DocumentChunkInput,
  DocumentChunkRepository,
  DocumentRepository,
  UsageRecordRepository,
} from "../../repositories/types.js";
import { chunkText } from "./chunker.js";
import { crawlWebsite, type CrawlOptions } from "./crawler.js";
import type { IngestionJobPayload } from "./ingestion.queue.js";
import { ingestionFailedError, normalizeText, parseFileBuffer } from "./parsers.js";

export interface IngestionProcessorDeps {
  documents: DocumentRepository;
  chunks: DocumentChunkRepository;
  storage: ObjectStorageAdapter;
  embeddings: EmbeddingProvider;
  logger: Logger;
  crawlOptions?: CrawlOptions;
  usageRecords?: UsageRecordRepository;
  metrics?: MetricsRegistry;
}

export class IngestionProcessor {
  constructor(private readonly deps: IngestionProcessorDeps) {}

  async processDocumentJob(payload: IngestionJobPayload): Promise<{ chunkCount: number }> {
    const doc = await this.deps.documents.findByIdInOrg(payload.organizationId, payload.documentId);

    if (!doc || doc.status === "deleted") {
      this.deps.logger.info(
        { documentId: payload.documentId, requestId: payload.requestId },
        "Skipping ingestion for missing or deleted document",
      );
      return { chunkCount: 0 };
    }

    if (doc.version !== payload.version) {
      this.deps.logger.info(
        {
          documentId: doc.id,
          jobVersion: payload.version,
          currentVersion: doc.version,
        },
        "Skipping superseded ingestion job version",
      );
      return { chunkCount: 0 };
    }

    await this.deps.documents.updateByIdInOrg(payload.organizationId, doc.id, {
      status: "processing",
      errorCode: undefined,
      errorMessage: undefined,
    });

    try {
      const extractedPieces = await this.extractDocumentText(doc);
      const rawChunks: Array<{
        content: string;
        tokenCount: number;
        metadata: { url?: string; title?: string };
      }> = [];

      for (const piece of extractedPieces) {
        const textChunks = chunkText(piece.text);
        for (const chunk of textChunks) {
          rawChunks.push({
            content: chunk.content,
            tokenCount: chunk.tokenCount,
            metadata: {
              url: piece.url,
              title: piece.title ?? doc.title,
            },
          });
        }
      }

      if (rawChunks.length === 0) {
        throw ingestionFailedError("No chunks could be produced from document content.");
      }

      const embeddingResult = await this.deps.embeddings.embedTexts(
        rawChunks.map((c) => c.content),
      );

      const chunkInputs: DocumentChunkInput[] = rawChunks.map((chunk, idx) => ({
        organizationId: payload.organizationId,
        knowledgeBaseId: payload.knowledgeBaseId,
        documentId: doc.id,
        version: doc.version,
        chunkIndex: idx,
        content: chunk.content,
        tokenCount: chunk.tokenCount,
        embedding: embeddingResult.embeddings[idx] ?? [],
        embeddingModel: embeddingResult.model,
        metadata: chunk.metadata,
      }));

      await this.deps.chunks.replaceChunksForDocumentVersion(
        payload.organizationId,
        doc.id,
        doc.version,
        chunkInputs,
      );

      await this.deps.documents.updateByIdInOrg(payload.organizationId, doc.id, {
        status: "completed",
        chunkCount: chunkInputs.length,
        errorCode: undefined,
        errorMessage: undefined,
      });

      if (this.deps.usageRecords) {
        await this.deps.usageRecords.recordIdempotent({
          organizationId: payload.organizationId,
          metricType: "ingestion_chunks",
          quantity: chunkInputs.length,
          idempotencyKey: `ingestion_${doc.id}_v${doc.version}`,
        });
      }
      this.deps.metrics?.recordIngestionJob("completed");

      this.deps.logger.info(
        {
          documentId: doc.id,
          version: doc.version,
          chunkCount: chunkInputs.length,
          requestId: payload.requestId,
        },
        "Document ingestion completed",
      );

      return { chunkCount: chunkInputs.length };
    } catch (err) {
      const errorCode = err instanceof AppError ? err.code : "INGESTION_FAILED";
      const errorMessage =
        err instanceof AppError ? err.message : "Document ingestion failed unexpectedly.";

      await this.deps.documents.updateByIdInOrg(payload.organizationId, doc.id, {
        status: "failed",
        errorCode,
        errorMessage,
      });
      this.deps.metrics?.recordIngestionJob("failed");

      this.deps.logger.error(
        {
          err,
          documentId: doc.id,
          version: doc.version,
          errorCode,
          requestId: payload.requestId,
        },
        "Document ingestion failed",
      );

      throw err;
    }
  }

  private async extractDocumentText(doc: {
    sourceType: string;
    sourceUri?: string;
    mimeType?: string;
    title: string;
    content?: string;
  }): Promise<Array<{ text: string; url?: string; title?: string }>> {
    if (doc.sourceType === "faq") {
      const normalized = normalizeText(doc.content ?? "");
      if (!normalized) {
        throw ingestionFailedError("FAQ content is empty.");
      }
      return [{ text: normalized, title: doc.title }];
    }

    if (doc.sourceType === "file") {
      if (!doc.sourceUri) {
        throw ingestionFailedError("File document missing storage key.");
      }
      const buffer = await this.deps.storage.getObject(doc.sourceUri);
      const text = await parseFileBuffer({
        buffer,
        mimeType: doc.mimeType,
        title: doc.title,
      });
      return [{ text, title: doc.title }];
    }

    if (doc.sourceType === "website") {
      if (!doc.sourceUri) {
        throw ingestionFailedError("Website document missing target URL.");
      }
      const pages = await crawlWebsite(doc.sourceUri, this.deps.crawlOptions);
      if (pages.length === 0) {
        throw ingestionFailedError("No readable content extracted from website.");
      }
      return pages.map((page) => ({
        text: page.text,
        url: page.url,
        title: page.title,
      }));
    }

    throw ingestionFailedError(`Unsupported source type '${doc.sourceType}'.`);
  }
}
