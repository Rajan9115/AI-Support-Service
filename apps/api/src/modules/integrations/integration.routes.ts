import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { sendSuccess } from "../../http/response.js";
import { requireRole } from "../../middleware/auth.js";
import { validateRequest } from "../../middleware/validate.js";
import type { ExternalIntegrationService } from "./integration.service.js";

const projectParamsSchema = z.object({
  projectId: z.string().min(1),
});

const integrationParamsSchema = z.object({
  projectId: z.string().min(1),
  integrationId: z.string().min(1),
});

const createIntegrationSchema = z.object({
  name: z
    .string()
    .min(2)
    .max(80)
    .regex(/^[a-zA-Z0-9_-]+$/),
  description: z.string().min(3).max(500),
  baseUrl: z.string().url().max(500),
  allowedPaths: z.array(z.string().min(1).max(200)).min(1).max(30),
  method: z.enum(["GET", "POST"]).optional(),
  timeoutMs: z.number().int().min(500).max(15000).optional(),
  maxResponseBytes: z
    .number()
    .int()
    .min(1024)
    .max(1024 * 1024)
    .optional(),
  authType: z.enum(["none", "bearer", "header"]).optional(),
  authHeaderName: z.string().min(2).max(100).optional(),
  secret: z.string().min(1).max(2000).optional(),
  enabled: z.boolean().optional(),
  requiresApproval: z.boolean().optional(),
});

const updateIntegrationSchema = createIntegrationSchema.partial();

const executeIntegrationSchema = z.object({
  path: z.string().min(1).max(300),
  payload: z.record(z.string(), z.unknown()).optional(),
  approved: z.boolean().optional(),
});

export function createIntegrationRouter(params: {
  integrationService: ExternalIntegrationService;
}): Router {
  const router = Router({ mergeParams: true });

  router.get(
    "/",
    validateRequest({ params: projectParamsSchema }),
    async (req: Request, res: Response) => {
      const items = await params.integrationService.listIntegrations(
        req.tenant!.organizationId,
        req.params.projectId as string,
      );
      sendSuccess(res, items);
    },
  );

  router.post(
    "/",
    requireRole("owner", "admin"),
    validateRequest({ params: projectParamsSchema, body: createIntegrationSchema }),
    async (req: Request, res: Response) => {
      const created = await params.integrationService.createIntegration(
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
    "/:integrationId",
    requireRole("owner", "admin"),
    validateRequest({ params: integrationParamsSchema, body: updateIntegrationSchema }),
    async (req: Request, res: Response) => {
      const updated = await params.integrationService.updateIntegration(
        req.tenant!.organizationId,
        req.params.projectId as string,
        req.params.integrationId as string,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, updated);
    },
  );

  router.delete(
    "/:integrationId",
    requireRole("owner", "admin"),
    validateRequest({ params: integrationParamsSchema }),
    async (req: Request, res: Response) => {
      await params.integrationService.deleteIntegration(
        req.tenant!.organizationId,
        req.params.projectId as string,
        req.params.integrationId as string,
        req.auth!.userId,
        req.requestId,
      );
      sendSuccess(res, { deleted: true });
    },
  );

  router.post(
    "/:integrationId/execute",
    requireRole("owner", "admin"),
    validateRequest({ params: integrationParamsSchema, body: executeIntegrationSchema }),
    async (req: Request, res: Response) => {
      const outcome = await params.integrationService.executeIntegration(
        req.tenant!.organizationId,
        req.params.projectId as string,
        req.params.integrationId as string,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, outcome);
    },
  );

  return router;
}
