import type { Server } from "node:http";
import { createApp } from "./app.js";
import { getAllowedDashboardOrigins, loadApiEnv, loadProcessEnvFromDotEnv } from "./config/env.js";
import { createMongooseRepositories, createV1Modules } from "./container.js";
import { createMongoLifecycle } from "./infrastructure/database/mongo.js";
import { createLogger } from "./infrastructure/logger/logger.js";
import { MetricsRegistry } from "./infrastructure/metrics/metrics.js";
import {
  createSocketIoRealtime,
  noopRealtimeEmitter,
  type RealtimeEmitter,
} from "./infrastructure/realtime/socket.js";
import { createRedisLifecycle } from "./infrastructure/redis/redis.js";
import { BullMqIngestionQueue } from "./modules/ingestion/ingestion.queue.js";
import { BullMqWebhookQueue } from "./modules/webhooks/webhook.queue.js";
import { GeminiAiProvider } from "./providers/gemini.provider.js";

async function startServer(): Promise<void> {
  loadProcessEnvFromDotEnv();
  const env = loadApiEnv();
  const logger = createLogger(env.LOG_LEVEL);
  const mongo = createMongoLifecycle(env.MONGODB_URI, logger);
  const redis = createRedisLifecycle(env.REDIS_URL, logger);

  await mongo.connect();
  await redis.connect();

  const ingestionQueue = new BullMqIngestionQueue(redis.client);
  const webhookQueue = new BullMqWebhookQueue(redis.client);
  const aiProvider = env.GEMINI_API_KEY
    ? new GeminiAiProvider({
        apiKey: env.GEMINI_API_KEY,
        defaultModel: env.GEMINI_MODEL,
        embeddingModel: env.GEMINI_EMBEDDING_MODEL,
      })
    : undefined;

  const repositories = createMongooseRepositories();
  const metrics = new MetricsRegistry();
  let realtimeTarget: RealtimeEmitter = noopRealtimeEmitter;
  const realtimeProxy: RealtimeEmitter = {
    emitNewMessage: (event) => realtimeTarget.emitNewMessage(event),
    emitConversationUpdated: (event) => realtimeTarget.emitConversationUpdated(event),
    close: () => realtimeTarget.close(),
  };

  const v1 = createV1Modules({
    repositories,
    sessionSecret: env.SESSION_SECRET,
    isProduction: env.NODE_ENV === "production",
    ingestionQueue,
    webhookQueue,
    aiProvider,
    logger,
    realtime: realtimeProxy,
    metrics,
  });

  const allowedOrigins = getAllowedDashboardOrigins(env);
  const app = createApp({
    logger,
    allowedOrigins,
    isRuntimeOriginAllowed: (origin) =>
      repositories.projects.isOriginAllowed?.(origin) ?? Promise.resolve(false),
    readinessChecks: {
      checkMongo: mongo.isReady,
      checkRedis: redis.isReady,
    },
    metrics,
    metricsToken: env.METRICS_TOKEN,
    v1Routers: {
      auth: v1.authRouter,
      organizations: v1.organizationRouter,
      projects: v1.projectRouter,
      knowledgeBases: v1.knowledgeBaseRouter,
      documents: v1.documentRouter,
      runtime: v1.runtimeRouter,
      conversations: v1.conversationsRouter,
      tickets: v1.ticketsRouter,
      analytics: v1.analyticsRouter,
    },
  });

  const server: Server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, "ResolveAI API server listening");
  });

  realtimeTarget = createSocketIoRealtime({
    httpServer: server,
    allowedOrigins,
    sessionSecret: env.SESSION_SECRET,
    resolveUserOrgId: async (userId) => {
      const memberships = await repositories.organizations.listMembersByUser(userId);
      return memberships[0]?.organizationId ?? null;
    },
    logger,
  });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;

    logger.info({ signal }, "Graceful shutdown initiated");

    const closeHttp = new Promise<void>((resolve) => {
      server.close(() => {
        logger.info("HTTP server closed");
        resolve();
      });
    });

    const forceTimeout = setTimeout(() => {
      logger.error("Forced shutdown after timeout");
      process.exit(1);
    }, 10_000);
    forceTimeout.unref();

    try {
      await closeHttp;
      await Promise.allSettled([
        realtimeProxy.close(),
        ingestionQueue.close(),
        webhookQueue.close(),
        mongo.disconnect(),
        redis.disconnect(),
      ]);
      clearTimeout(forceTimeout);
      process.exit(0);
    } catch (err) {
      logger.error({ err }, "Error during graceful shutdown");
      process.exit(1);
    }
  };

  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
}

void startServer().catch((err: unknown) => {
  const fallbackLogger = createLogger("error");
  fallbackLogger.fatal({ err }, "Failed to start ResolveAI API server");
  process.exit(1);
});
