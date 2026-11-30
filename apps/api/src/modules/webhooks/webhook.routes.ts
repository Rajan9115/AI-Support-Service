import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { WEBHOOK_EVENT_TYPES } from "@resolveai/shared";
import { sendSuccess } from "../../http/response.js";
import { requireRole } from "../../middleware/auth.js";
import { validateRequest } from "../../middleware/validate.js";
import type { WebhookService } from "./webhook.service.js";

const projectParamsSchema = z.object({
  projectId: z.string().min(1),
});

const webhookParamsSchema = z.object({
  projectId: z.string().min(1),
  webhookId: z.string().min(1),
});

const deliveryParamsSchema = z.object({
  projectId: z.string().min(1),
  webhookId: z.string().min(1),
  deliveryId: z.string().min(1),
});

const webhookEventEnum = z.enum(WEBHOOK_EVENT_TYPES);

const createWebhookSchema = z.object({
  url: z.string().url().max(1000),
  description: z.string().max(300).optional(),
  events: z.array(webhookEventEnum).min(1).max(20),
  enabled: z.boolean().optional(),
});

const updateWebhookSchema = z.object({
  url: z.string().url().max(1000).optional(),
  description: z.string().max(300).optional(),
  events: z.array(webhookEventEnum).min(1).max(20).optional(),
  enabled: z.boolean().optional(),
});

export function createWebhookRouter(params: { webhookService: WebhookService }): Router {
  const router = Router({ mergeParams: true });

  router.get(
    "/",
    validateRequest({ params: projectParamsSchema }),
    async (req: Request, res: Response) => {
      const items = await params.webhookService.listWebhooks(
        req.tenant!.organizationId,
        req.params.projectId as string,
      );
      sendSuccess(res, items);
    },
  );

  router.post(
    "/",
    requireRole("owner", "admin"),
    validateRequest({ params: projectParamsSchema, body: createWebhookSchema }),
    async (req: Request, res: Response) => {
      const created = await params.webhookService.createWebhook(
        req.tenant!.organizationId,
        req.params.projectId as string,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, created, 201);
    },
  );

  router.patch(
    "/:webhookId",
    requireRole("owner", "admin"),
    validateRequest({ params: webhookParamsSchema, body: updateWebhookSchema }),
    async (req: Request, res: Response) => {
      const updated = await params.webhookService.updateWebhook(
        req.tenant!.organizationId,
        req.params.projectId as string,
        req.params.webhookId as string,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, updated);
    },
  );

  router.post(
    "/:webhookId/rotate-secret",
    requireRole("owner", "admin"),
    validateRequest({ params: webhookParamsSchema }),
    async (req: Request, res: Response) => {
      const rotated = await params.webhookService.rotateSecret(
        req.tenant!.organizationId,
        req.params.projectId as string,
        req.params.webhookId as string,
        req.auth!.userId,
        req.requestId,
      );
      sendSuccess(res, rotated);
    },
  );

  router.delete(
    "/:webhookId",
    requireRole("owner", "admin"),
    validateRequest({ params: webhookParamsSchema }),
    async (req: Request, res: Response) => {
      await params.webhookService.deleteWebhook(
        req.tenant!.organizationId,
        req.params.projectId as string,
        req.params.webhookId as string,
        req.auth!.userId,
        req.requestId,
      );
      sendSuccess(res, { deleted: true });
    },
  );

  router.get(
    "/:webhookId/deliveries",
    validateRequest({ params: webhookParamsSchema }),
    async (req: Request, res: Response) => {
      const deliveries = await params.webhookService.listDeliveries(
        req.tenant!.organizationId,
        req.params.projectId as string,
        req.params.webhookId as string,
      );
      sendSuccess(res, deliveries);
    },
  );

  router.post(
    "/:webhookId/test",
    requireRole("owner", "admin"),
    validateRequest({ params: webhookParamsSchema }),
    async (req: Request, res: Response) => {
      const delivery = await params.webhookService.triggerTestWebhook(
        req.tenant!.organizationId,
        req.params.projectId as string,
        req.params.webhookId as string,
        req.auth!.userId,
        req.requestId,
      );
      sendSuccess(res, delivery, 201);
    },
  );

  router.post(
    "/:webhookId/deliveries/:deliveryId/replay",
    requireRole("owner", "admin"),
    validateRequest({ params: deliveryParamsSchema }),
    async (req: Request, res: Response) => {
      const delivery = await params.webhookService.replayDelivery(
        req.tenant!.organizationId,
        req.params.projectId as string,
        req.params.webhookId as string,
        req.params.deliveryId as string,
        req.auth!.userId,
        req.requestId,
      );
      sendSuccess(res, delivery);
    },
  );

  return router;
}
