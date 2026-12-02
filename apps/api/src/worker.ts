import { UnrecoverableError, Worker } from "bullmq";
import { loadApiEnv, loadProcessEnvFromDotEnv } from "./config/env.js";
import { AppError } from "./errors/app-error.js";
import { createMongoLifecycle } from "./infrastructure/database/mongo.js";
import { createLogger } from "./infrastructure/logger/logger.js";
import { MetricsRegistry } from "./infrastructure/metrics/metrics.js";
import { createRedisLifecycle } from "./infrastructure/redis/redis.js";
import { LocalPrivateObjectStorage } from "./infrastructure/storage/object-storage.js";
import { IngestionProcessor } from "./modules/ingestion/ingestion.processor.js";
import {
  INGESTION_QUEUE_NAME,
  type IngestionJobPayload,
} from "./modules/ingestion/ingestion.queue.js";
import {
  WEBHOOK_QUEUE_NAME,
  type WebhookDeliveryJobPayload,
} from "./modules/webhooks/webhook.queue.js";
import { WebhookService } from "./modules/webhooks/webhook.service.js";
import { DeterministicStubEmbeddingProvider } from "./providers/embedding.provider.js";
import { GeminiAiProvider } from "./providers/gemini.provider.js";
import {
  MongooseAuditLogRepository,
  MongooseDocumentChunkRepository,
  MongooseDocumentRepository,
  MongooseProjectRepository,
  MongooseUsageRecordRepository,
  MongooseWebhookDeliveryRepository,
  MongooseWebhookRepository,
} from "./repositories/mongoose.repositories.js";

async function startWorker(): Promise<void> {
  loadProcessEnvFromDotEnv();
  const env = loadApiEnv();
  const logger = createLogger(env.LOG_LEVEL);
  const mongo = createMongoLifecycle(env.MONGODB_URI, logger);
  const redis = createRedisLifecycle(env.REDIS_URL, logger);

  await mongo.connect();
  await redis.connect();

  if (env.NODE_ENV === "production" && !env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is required in production for ingestion embeddings.");
  }

  const embeddings = env.GEMINI_API_KEY
    ? new GeminiAiProvider({
        apiKey: env.GEMINI_API_KEY,
        defaultModel: env.GEMINI_MODEL,
        embeddingModel: env.GEMINI_EMBEDDING_MODEL,
      })
    : new DeterministicStubEmbeddingProvider();

  const metrics = new MetricsRegistry();
  const processor = new IngestionProcessor({
    documents: new MongooseDocumentRepository(),
    chunks: new MongooseDocumentChunkRepository(),
    storage: new LocalPrivateObjectStorage(".storage/private", env.SESSION_SECRET),
    embeddings,
    logger,
    usageRecords: new MongooseUsageRecordRepository(),
    metrics,
  });

  const worker = new Worker<IngestionJobPayload>(
    INGESTION_QUEUE_NAME,
    async (job) => {
      try {
        await processor.processDocumentJob(job.data);
      } catch (err) {
        if (err instanceof AppError && !err.retryable) {
          throw new UnrecoverableError(err.message);
        }
        throw err;
      }
    },
    {
      connection: redis.client as never,
      concurrency: 2,
    },
  );

  worker.on("failed", (job, err) => {
    logger.error(
      {
        jobId: job?.id,
        documentId: job?.data?.documentId,
        attemptsMade: job?.attemptsMade,
        err,
      },
      "Ingestion worker job failed",
    );
  });

  logger.info({ queue: INGESTION_QUEUE_NAME }, "ResolveAI ingestion worker started");

  const webhookService = new WebhookService({
    projects: new MongooseProjectRepository(),
    webhooks: new MongooseWebhookRepository(),
    webhookDeliveries: new MongooseWebhookDeliveryRepository(),
    auditLogs: new MongooseAuditLogRepository(),
    sessionSecret: env.SESSION_SECRET,
    logger,
    metrics,
  });

  const webhookWorker = new Worker<WebhookDeliveryJobPayload>(
    WEBHOOK_QUEUE_NAME,
    async (job) => {
      try {
        await webhookService.processDeliveryJob(job.data, { throwOnRetryable: true });
      } catch (err) {
        if (err instanceof AppError && !err.retryable) {
          throw new UnrecoverableError(err.message);
        }
        throw err;
      }
    },
    {
      connection: redis.client as never,
      concurrency: 5,
    },
  );

  webhookWorker.on("failed", (job, err) => {
    logger.error(
      {
        jobId: job?.id,
        deliveryId: job?.data?.deliveryId,
        attemptsMade: job?.attemptsMade,
        err,
      },
      "Webhook delivery worker job failed",
    );
  });

  logger.info({ queue: WEBHOOK_QUEUE_NAME }, "ResolveAI webhook worker started");

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Shutting down workers");
    await Promise.allSettled([worker.close(), webhookWorker.close()]);
    await Promise.allSettled([mongo.disconnect(), redis.disconnect()]);
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

void startWorker().catch((err: unknown) => {
  const fallbackLogger = createLogger("error");
  fallbackLogger.fatal({ err }, "Failed to start ResolveAI ingestion worker");
  process.exit(1);
});
