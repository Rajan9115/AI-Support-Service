import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { sendSuccess } from "../../http/response.js";
import {
  requireRole,
  type createRequireAuthMiddleware,
  type createRequireTenantMiddleware,
} from "../../middleware/auth.js";
import { validateRequest } from "../../middleware/validate.js";
import type { AnalyticsService } from "./analytics.service.js";

const overviewQuerySchema = z.object({
  projectId: z.string().min(1).optional(),
  days: z.coerce.number().int().min(1).max(365).optional(),
});

const auditQuerySchema = z.object({
  projectId: z.string().min(1).optional(),
  action: z.string().min(1).max(120).optional(),
  resourceType: z.string().min(1).max(120).optional(),
  offset: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const retentionBodySchema = z.object({
  retentionDays: z.number().int().min(7).max(3650),
});

export function createAnalyticsRouter(params: {
  analyticsService: AnalyticsService;
  requireAuth: ReturnType<typeof createRequireAuthMiddleware>;
  requireTenant: ReturnType<typeof createRequireTenantMiddleware>;
}): Router {
  const router = Router();
  router.use(params.requireAuth, params.requireTenant);

  router.get(
    "/overview",
    validateRequest({ query: overviewQuerySchema }),
    async (req: Request, res: Response) => {
      const parsed = overviewQuerySchema.parse(req.query);
      const overview = await params.analyticsService.getOverview(
        req.tenant!.organizationId,
        parsed,
      );
      sendSuccess(res, overview);
    },
  );

  router.get(
    "/audit-logs",
    requireRole("owner", "admin"),
    validateRequest({ query: auditQuerySchema }),
    async (req: Request, res: Response) => {
      const parsed = auditQuerySchema.parse(req.query);
      const logs = await params.analyticsService.listAuditLogs(req.tenant!.organizationId, parsed);
      sendSuccess(res, logs);
    },
  );

  router.post(
    "/audit-logs/retention",
    requireRole("owner"),
    validateRequest({ body: retentionBodySchema }),
    async (req: Request, res: Response) => {
      const result = await params.analyticsService.applyAuditRetention(
        req.tenant!.organizationId,
        req.auth!.userId,
        req.body.retentionDays,
        req.requestId,
      );
      sendSuccess(res, result);
    },
  );

  router.get("/metrics", requireRole("owner", "admin"), (_req: Request, res: Response) => {
    sendSuccess(res, params.analyticsService.getMetricsSnapshot() ?? {});
  });

  return router;
}
