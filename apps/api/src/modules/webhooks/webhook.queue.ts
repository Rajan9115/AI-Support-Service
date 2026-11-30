import { Queue } from "bullmq";
import type { Redis } from "ioredis";

export const WEBHOOK_QUEUE_NAME = "resolveai-webhooks";

export interface WebhookDeliveryJobPayload {
  organizationId: string;
  deliveryId: string;
  requestId: string;
}

export interface WebhookQueueAdapter {
  enqueueDelivery(payload: WebhookDeliveryJobPayload): Promise<{ jobId: string }>;
  close(): Promise<void>;
}

export class BullMqWebhookQueue implements WebhookQueueAdapter {
  private readonly queue: Queue<WebhookDeliveryJobPayload>;

  constructor(connection: Redis) {
    this.queue = new Queue<WebhookDeliveryJobPayload>(WEBHOOK_QUEUE_NAME, {
      connection: connection as never,
      defaultJobOptions: {
        attempts: 4,
        backoff: {
          type: "exponential",
          delay: 1000,
        },
        removeOnComplete: 200,
        removeOnFail: false,
      },
    });
  }

  async enqueueDelivery(payload: WebhookDeliveryJobPayload): Promise<{ jobId: string }> {
    const jobId = `webhook_${payload.deliveryId}`;
    await this.queue.add("deliver-webhook", payload, { jobId });
    return { jobId };
  }

  async close(): Promise<void> {
    await this.queue.close();
  }
}
