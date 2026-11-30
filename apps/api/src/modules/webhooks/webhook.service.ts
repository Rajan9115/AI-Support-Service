import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import {
  ERROR_CODES,
  type WebhookEventEnvelope,
  type WebhookEventPayloadMap,
  type WebhookEventType,
} from "@resolveai/shared";
import { AppError, notFoundError } from "../../errors/app-error.js";
import type { MetricsRegistry } from "../../infrastructure/metrics/metrics.js";
import type {
  AuditLogRepository,
  ProjectRepository,
  WebhookDeliveryRecord,
  WebhookDeliveryRepository,
  WebhookRecord,
  WebhookRepository,
} from "../../repositories/types.js";
import {
  decryptSecret,
  encryptSecret,
  generateWebhookSecret,
  signWebhookPayload,
} from "../../security/crypto.js";
import {
  assertSafePublicUrl,
  safeHttpRequestWithRedirects,
  type DnsLookupFn,
} from "../../security/ssrf-guard.js";
import type { WebhookQueueAdapter } from "./webhook.queue.js";

export interface WebhookPublicView {
  id: string;
  organizationId: string;
  projectId: string;
  url: string;
  description?: string;
  events: WebhookEventType[];
  secretPrefix: string;
  enabled: boolean;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface WebhookDispatcher {
  dispatchEvent<TType extends WebhookEventType>(input: {
    organizationId: string;
    projectId: string;
    eventType: TType;
    eventId?: string;
    data: WebhookEventPayloadMap[TType];
    requestId: string;
  }): Promise<WebhookDeliveryRecord[]>;
}

export interface WebhookServiceDeps {
  projects: ProjectRepository;
  webhooks: WebhookRepository;
  webhookDeliveries: WebhookDeliveryRepository;
  auditLogs: AuditLogRepository;
  sessionSecret: string;
  webhookQueue?: WebhookQueueAdapter;
  logger?: Logger;
  dnsLookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
  maxDeliveryAttempts?: number;
  metrics?: MetricsRegistry;
}

function toPublicWebhook(record: WebhookRecord): WebhookPublicView {
  return {
    id: record.id,
    organizationId: record.organizationId,
    projectId: record.projectId,
    url: record.url,
    description: record.description,
    events: record.events,
    secretPrefix: record.secretPrefix,
    enabled: record.enabled,
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export class WebhookService implements WebhookDispatcher {
  constructor(private readonly deps: WebhookServiceDeps) {}

  private async requireProject(organizationId: string, projectId: string): Promise<void> {
    const project = await this.deps.projects.findByIdInOrg(organizationId, projectId);
    if (!project) {
      throw notFoundError("Project not found.");
    }
  }

  async listWebhooks(organizationId: string, projectId: string): Promise<WebhookPublicView[]> {
    await this.requireProject(organizationId, projectId);
    const items = await this.deps.webhooks.listByProjectInOrg(organizationId, projectId);
    return items.map(toPublicWebhook);
  }

  async createWebhook(
    organizationId: string,
    projectId: string,
    actorId: string,
    input: {
      url: string;
      description?: string;
      events: WebhookEventType[];
      enabled?: boolean;
    },
    requestId: string,
  ): Promise<{ webhook: WebhookPublicView; secret: string }> {
    await this.requireProject(organizationId, projectId);
    await assertSafePublicUrl(input.url, this.deps.dnsLookup);

    const secret = generateWebhookSecret();
    const encryptedSecret = encryptSecret(secret.plaintext, this.deps.sessionSecret);

    const created = await this.deps.webhooks.create({
      organizationId,
      projectId,
      url: input.url,
      description: input.description,
      events: Array.from(new Set(input.events)),
      secretPrefix: secret.secretPrefix,
      secretHash: secret.secretHash,
      encryptedSecret,
      enabled: input.enabled ?? true,
      createdByUserId: actorId,
    });

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: "webhook.created",
      resourceType: "webhook",
      resourceId: created.id,
      metadata: { events: created.events, secretPrefix: created.secretPrefix },
      requestId,
    });

    return { webhook: toPublicWebhook(created), secret: secret.plaintext };
  }

  async updateWebhook(
    organizationId: string,
    projectId: string,
    webhookId: string,
    actorId: string,
    input: {
      url?: string;
      description?: string;
      events?: WebhookEventType[];
      enabled?: boolean;
    },
    requestId: string,
  ): Promise<WebhookPublicView> {
    await this.requireProject(organizationId, projectId);
    if (input.url) {
      await assertSafePublicUrl(input.url, this.deps.dnsLookup);
    }

    const updated = await this.deps.webhooks.updateByIdInProject(
      organizationId,
      projectId,
      webhookId,
      {
        ...(input.url !== undefined ? { url: input.url } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.events !== undefined ? { events: Array.from(new Set(input.events)) } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      },
    );

    if (!updated) {
      throw notFoundError("Webhook not found.");
    }

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: "webhook.updated",
      resourceType: "webhook",
      resourceId: updated.id,
      metadata: { enabled: updated.enabled, events: updated.events },
      requestId,
    });

    return toPublicWebhook(updated);
  }

  async rotateSecret(
    organizationId: string,
    projectId: string,
    webhookId: string,
    actorId: string,
    requestId: string,
  ): Promise<{ webhook: WebhookPublicView; secret: string }> {
    await this.requireProject(organizationId, projectId);
    const secret = generateWebhookSecret();
    const encryptedSecret = encryptSecret(secret.plaintext, this.deps.sessionSecret);

    const updated = await this.deps.webhooks.updateByIdInProject(
      organizationId,
      projectId,
      webhookId,
      {
        secretPrefix: secret.secretPrefix,
        secretHash: secret.secretHash,
        encryptedSecret,
      },
    );

    if (!updated) {
      throw notFoundError("Webhook not found.");
    }

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: "webhook.secret_rotated",
      resourceType: "webhook",
      resourceId: updated.id,
      metadata: { secretPrefix: updated.secretPrefix },
      requestId,
    });

    return { webhook: toPublicWebhook(updated), secret: secret.plaintext };
  }

  async deleteWebhook(
    organizationId: string,
    projectId: string,
    webhookId: string,
    actorId: string,
    requestId: string,
  ): Promise<void> {
    await this.requireProject(organizationId, projectId);
    const deleted = await this.deps.webhooks.deleteByIdInProject(
      organizationId,
      projectId,
      webhookId,
    );
    if (!deleted) {
      throw notFoundError("Webhook not found.");
    }

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: "webhook.deleted",
      resourceType: "webhook",
      resourceId: webhookId,
      requestId,
    });
  }

  async listDeliveries(
    organizationId: string,
    projectId: string,
    webhookId: string,
    limit: number = 50,
  ): Promise<WebhookDeliveryRecord[]> {
    await this.requireProject(organizationId, projectId);
    const webhook = await this.deps.webhooks.findByIdInProject(
      organizationId,
      projectId,
      webhookId,
    );
    if (!webhook) {
      throw notFoundError("Webhook not found.");
    }
    return this.deps.webhookDeliveries.listByWebhookInProject(
      organizationId,
      projectId,
      webhookId,
      limit,
    );
  }

  async triggerTestWebhook(
    organizationId: string,
    projectId: string,
    webhookId: string,
    actorId: string,
    requestId: string,
  ): Promise<WebhookDeliveryRecord> {
    await this.requireProject(organizationId, projectId);
    const webhook = await this.deps.webhooks.findByIdInProject(
      organizationId,
      projectId,
      webhookId,
    );
    if (!webhook) {
      throw notFoundError("Webhook not found.");
    }

    const eventId = `evt_test_${randomUUID()}`;
    const envelope: WebhookEventEnvelope<"webhook.test"> = {
      id: eventId,
      type: "webhook.test",
      createdAt: new Date().toISOString(),
      organizationId,
      projectId,
      data: {
        message: "ResolveAI webhook connectivity test",
        webhookId: webhook.id,
      },
    };

    const { record } = await this.deps.webhookDeliveries.createIdempotent({
      organizationId,
      projectId,
      webhookId: webhook.id,
      eventId,
      eventType: "webhook.test",
      payload: envelope as unknown as Record<string, unknown>,
      maxAttempts: this.deps.maxDeliveryAttempts ?? 4,
    });

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: "webhook.test_triggered",
      resourceType: "webhook",
      resourceId: webhook.id,
      metadata: { deliveryId: record.id },
      requestId,
    });

    if (this.deps.webhookQueue) {
      await this.deps.webhookQueue.enqueueDelivery({
        organizationId,
        deliveryId: record.id,
        requestId,
      });
      return record;
    }

    return (
      (await this.processDeliveryJob({ organizationId, deliveryId: record.id, requestId })) ??
      record
    );
  }

  async replayDelivery(
    organizationId: string,
    projectId: string,
    webhookId: string,
    deliveryId: string,
    actorId: string,
    requestId: string,
  ): Promise<WebhookDeliveryRecord> {
    await this.requireProject(organizationId, projectId);
    const webhook = await this.deps.webhooks.findByIdInProject(
      organizationId,
      projectId,
      webhookId,
    );
    if (!webhook) {
      throw notFoundError("Webhook not found.");
    }

    const delivery = await this.deps.webhookDeliveries.findByIdInOrg(organizationId, deliveryId);
    if (!delivery || delivery.webhookId !== webhookId || delivery.projectId !== projectId) {
      throw notFoundError("Webhook delivery not found.");
    }

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: "webhook.delivery_replayed",
      resourceType: "webhook_delivery",
      resourceId: delivery.id,
      requestId,
    });

    return (
      (await this.processDeliveryJob({ organizationId, deliveryId: delivery.id, requestId })) ??
      delivery
    );
  }

  async dispatchEvent<TType extends WebhookEventType>(input: {
    organizationId: string;
    projectId: string;
    eventType: TType;
    eventId?: string;
    data: WebhookEventPayloadMap[TType];
    requestId: string;
  }): Promise<WebhookDeliveryRecord[]> {
    const webhooks = await this.deps.webhooks.listEnabledForEvent(
      input.organizationId,
      input.projectId,
      input.eventType,
    );
    if (webhooks.length === 0) {
      return [];
    }

    const eventId = input.eventId ?? `evt_${randomUUID()}`;
    const envelope: WebhookEventEnvelope<TType> = {
      id: eventId,
      type: input.eventType,
      createdAt: new Date().toISOString(),
      organizationId: input.organizationId,
      projectId: input.projectId,
      data: input.data,
    };

    const records: WebhookDeliveryRecord[] = [];
    for (const webhook of webhooks) {
      const { record, created } = await this.deps.webhookDeliveries.createIdempotent({
        organizationId: input.organizationId,
        projectId: input.projectId,
        webhookId: webhook.id,
        eventId,
        eventType: input.eventType,
        payload: envelope as unknown as Record<string, unknown>,
        maxAttempts: this.deps.maxDeliveryAttempts ?? 4,
      });

      if (!created) {
        records.push(record);
        continue;
      }

      if (this.deps.webhookQueue) {
        await this.deps.webhookQueue.enqueueDelivery({
          organizationId: input.organizationId,
          deliveryId: record.id,
          requestId: input.requestId,
        });
        records.push(record);
      } else {
        try {
          const delivered = await this.processDeliveryJob({
            organizationId: input.organizationId,
            deliveryId: record.id,
            requestId: input.requestId,
          });
          records.push(delivered ?? record);
        } catch (err) {
          this.deps.logger?.warn(
            { err, deliveryId: record.id, webhookId: webhook.id },
            "Inline webhook delivery attempt failed",
          );
          const refreshed = await this.deps.webhookDeliveries.findByIdInOrg(
            input.organizationId,
            record.id,
          );
          records.push(refreshed ?? record);
        }
      }
    }

    return records;
  }

  async processDeliveryJob(
    job: { organizationId: string; deliveryId: string; requestId: string },
    options: { throwOnRetryable?: boolean } = {},
  ): Promise<WebhookDeliveryRecord | null> {
    const delivery = await this.deps.webhookDeliveries.findByIdInOrg(
      job.organizationId,
      job.deliveryId,
    );
    if (!delivery) {
      return null;
    }
    if (delivery.status === "delivered") {
      return delivery;
    }

    const webhook = await this.deps.webhooks.findByIdInProject(
      delivery.organizationId,
      delivery.projectId,
      delivery.webhookId,
    );
    if (!webhook || !webhook.enabled) {
      return this.deps.webhookDeliveries.updateDeliveryOutcome(
        delivery.organizationId,
        delivery.id,
        {
          status: "dead_letter",
          attemptCount: delivery.attemptCount,
          lastError: "Webhook is disabled or no longer exists.",
        },
      );
    }

    const secret = decryptSecret(webhook.encryptedSecret, this.deps.sessionSecret);
    const rawBody = JSON.stringify(delivery.payload);
    const timestamp = Math.floor(Date.now() / 1000);
    const signatureHeader = signWebhookPayload(secret, timestamp, rawBody);
    const nextAttempt = delivery.attemptCount + 1;

    try {
      const response = await safeHttpRequestWithRedirects(webhook.url, {
        method: "POST",
        maxRedirects: 0,
        timeoutMs: 5000,
        maxBytes: 16 * 1024,
        lookup: this.deps.dnsLookup,
        fetchImpl: this.deps.fetchImpl,
        headers: {
          "Content-Type": "application/json",
          "X-ResolveAI-Event": delivery.eventType,
          "X-ResolveAI-Event-Id": delivery.eventId,
          "X-ResolveAI-Delivery-Id": delivery.id,
          "X-ResolveAI-Timestamp": String(timestamp),
          "X-ResolveAI-Signature": signatureHeader,
          "X-Request-Id": job.requestId,
        },
        body: rawBody,
      });

      if (response.ok) {
        this.deps.metrics?.recordWebhookDelivery("delivered");
        return this.deps.webhookDeliveries.updateDeliveryOutcome(
          delivery.organizationId,
          delivery.id,
          {
            status: "delivered",
            attemptCount: nextAttempt,
            lastHttpStatus: response.status,
            lastError: undefined,
            nextAttemptAt: undefined,
            responseSnippet: response.body.slice(0, 500),
            deliveredAt: new Date(),
          },
        );
      }

      const retryable = isRetryableHttpStatus(response.status);
      const exhausted = nextAttempt >= delivery.maxAttempts || !retryable;
      this.deps.metrics?.recordWebhookDelivery("failed");
      const backoffMs = Math.min(60_000, 1000 * 2 ** (nextAttempt - 1));
      const updated = await this.deps.webhookDeliveries.updateDeliveryOutcome(
        delivery.organizationId,
        delivery.id,
        {
          status: exhausted ? "dead_letter" : "failed",
          attemptCount: nextAttempt,
          lastHttpStatus: response.status,
          lastError: `Webhook target responded with HTTP ${response.status}`,
          responseSnippet: response.body.slice(0, 500),
          nextAttemptAt: exhausted ? undefined : new Date(Date.now() + backoffMs),
        },
      );

      if (!exhausted && retryable && options.throwOnRetryable) {
        throw new AppError({
          code: ERROR_CODES.DEPENDENCY_UNAVAILABLE,
          statusCode: 503,
          message: `Webhook target responded with HTTP ${response.status}`,
          retryable: true,
        });
      }

      return updated;
    } catch (err) {
      if (err instanceof AppError && err.code === ERROR_CODES.DEPENDENCY_UNAVAILABLE) {
        throw err;
      }

      const isSsrfOrPolicyError =
        err instanceof AppError &&
        (err.code === ERROR_CODES.FORBIDDEN || err.code === ERROR_CODES.VALIDATION_ERROR);
      const exhausted = isSsrfOrPolicyError || nextAttempt >= delivery.maxAttempts;
      const errorMessage = err instanceof Error ? err.message : "Webhook delivery failed.";
      const backoffMs = Math.min(60_000, 1000 * 2 ** (nextAttempt - 1));
      this.deps.metrics?.recordWebhookDelivery("failed");

      const updated = await this.deps.webhookDeliveries.updateDeliveryOutcome(
        delivery.organizationId,
        delivery.id,
        {
          status: exhausted ? "dead_letter" : "failed",
          attemptCount: nextAttempt,
          lastError: errorMessage,
          nextAttemptAt: exhausted ? undefined : new Date(Date.now() + backoffMs),
        },
      );

      if (!exhausted && options.throwOnRetryable) {
        throw new AppError({
          code: ERROR_CODES.DEPENDENCY_UNAVAILABLE,
          statusCode: 503,
          message: errorMessage,
          retryable: true,
        });
      }

      return updated;
    }
  }
}
