import { Queue } from "bullmq";
import type { Redis } from "ioredis";

export const INGESTION_QUEUE_NAME = "resolveai-ingestion";

export interface IngestionJobPayload {
  organizationId: string;
  knowledgeBaseId: string;
  documentId: string;
  version: number;
  requestId: string;
}

export interface IngestionQueueAdapter {
  enqueueDocument(payload: IngestionJobPayload): Promise<{ jobId: string }>;
  close(): Promise<void>;
}

export class BullMqIngestionQueue implements IngestionQueueAdapter {
  private readonly queue: Queue<IngestionJobPayload>;

  constructor(connection: Redis) {
    this.queue = new Queue<IngestionJobPayload>(INGESTION_QUEUE_NAME, {
      connection: connection as never,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 1000,
        },
        removeOnComplete: 100,
        removeOnFail: false,
      },
    });
  }

  async enqueueDocument(payload: IngestionJobPayload): Promise<{ jobId: string }> {
    const jobId = `ingestion_${payload.documentId}_v${payload.version}`;
    await this.queue.add("ingest-document", payload, { jobId });
    return { jobId };
  }

  async close(): Promise<void> {
    await this.queue.close();
  }
}
