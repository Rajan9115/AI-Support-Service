import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { sendSuccess } from "../../http/response.js";
import {
  requireRole,
  type createRequireAuthMiddleware,
  type createRequireTenantMiddleware,
} from "../../middleware/auth.js";
import { validateRequest } from "../../middleware/validate.js";
import type { KnowledgeBaseService } from "./knowledge-base.service.js";

const docParamsSchema = z.object({
  documentId: z.string().min(1),
});

const updateFaqSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  content: z.string().min(10).max(50000).optional(),
});

export function createDocumentRouter(params: {
  knowledgeBaseService: KnowledgeBaseService;
  requireAuth: ReturnType<typeof createRequireAuthMiddleware>;
  requireTenant: ReturnType<typeof createRequireTenantMiddleware>;
}): Router {
  const router = Router();

  router.use(params.requireAuth, params.requireTenant);

  router.get(
    "/:documentId/status",
    validateRequest({ params: docParamsSchema }),
    async (req: Request, res: Response) => {
      const doc = await params.knowledgeBaseService.getDocumentStatus(
        req.tenant!.organizationId,
        req.params.documentId as string,
      );
      sendSuccess(res, doc);
    },
  );

  router.patch(
    "/:documentId",
    requireRole("owner", "admin"),
    validateRequest({ params: docParamsSchema, body: updateFaqSchema }),
    async (req: Request, res: Response) => {
      const doc = await params.knowledgeBaseService.updateFaqDocument(
        req.tenant!.organizationId,
        req.params.documentId as string,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, doc);
    },
  );

  router.delete(
    "/:documentId",
    requireRole("owner", "admin"),
    validateRequest({ params: docParamsSchema }),
    async (req: Request, res: Response) => {
      await params.knowledgeBaseService.deleteDocument(
        req.tenant!.organizationId,
        req.params.documentId as string,
        req.auth!.userId,
        req.requestId,
      );
      sendSuccess(res, { deleted: true });
    },
  );

  return router;
}
