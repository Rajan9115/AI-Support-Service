import { Router, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import { validationError } from "../../errors/app-error.js";
import { sendSuccess } from "../../http/response.js";
import {
  requireRole,
  type createRequireAuthMiddleware,
  type createRequireTenantMiddleware,
} from "../../middleware/auth.js";
import { validateRequest } from "../../middleware/validate.js";
import { MAX_UPLOAD_SIZE_BYTES } from "../../security/file-validation.js";
import type { KnowledgeBaseService } from "./knowledge-base.service.js";

const createKbSchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(500).optional(),
});

const updateKbSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  description: z.string().max(500).optional(),
  status: z.enum(["active", "archived"]).optional(),
});

const kbParamsSchema = z.object({
  knowledgeBaseId: z.string().min(1),
});

const createFaqSchema = z.object({
  title: z.string().min(2).max(200),
  content: z.string().min(10).max(50000),
});

const registerWebsiteSchema = z.object({
  url: z.string().url(),
  title: z.string().min(2).max(200).optional(),
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_SIZE_BYTES },
});

export function createKnowledgeBaseRouter(params: {
  knowledgeBaseService: KnowledgeBaseService;
  requireAuth: ReturnType<typeof createRequireAuthMiddleware>;
  requireTenant: ReturnType<typeof createRequireTenantMiddleware>;
}): Router {
  const router = Router();

  router.use(params.requireAuth, params.requireTenant);

  router.get("/", async (req: Request, res: Response) => {
    const kbs = await params.knowledgeBaseService.listKnowledgeBases(req.tenant!.organizationId);
    sendSuccess(res, kbs);
  });

  router.post(
    "/",
    requireRole("owner", "admin"),
    validateRequest({ body: createKbSchema }),
    async (req: Request, res: Response) => {
      const kb = await params.knowledgeBaseService.createKnowledgeBase(
        req.tenant!.organizationId,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, kb, 201);
    },
  );

  router.get(
    "/:knowledgeBaseId",
    validateRequest({ params: kbParamsSchema }),
    async (req: Request, res: Response) => {
      const data = await params.knowledgeBaseService.getKnowledgeBase(
        req.tenant!.organizationId,
        req.params.knowledgeBaseId as string,
      );
      sendSuccess(res, data);
    },
  );

  router.patch(
    "/:knowledgeBaseId",
    requireRole("owner", "admin"),
    validateRequest({ params: kbParamsSchema, body: updateKbSchema }),
    async (req: Request, res: Response) => {
      const kb = await params.knowledgeBaseService.updateKnowledgeBase(
        req.tenant!.organizationId,
        req.params.knowledgeBaseId as string,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, kb);
    },
  );

  router.delete(
    "/:knowledgeBaseId",
    requireRole("owner"),
    validateRequest({ params: kbParamsSchema }),
    async (req: Request, res: Response) => {
      await params.knowledgeBaseService.deleteKnowledgeBase(
        req.tenant!.organizationId,
        req.params.knowledgeBaseId as string,
        req.auth!.userId,
        req.requestId,
      );
      sendSuccess(res, { deleted: true });
    },
  );

  router.get(
    "/:knowledgeBaseId/documents",
    validateRequest({ params: kbParamsSchema }),
    async (req: Request, res: Response) => {
      const docs = await params.knowledgeBaseService.listDocuments(
        req.tenant!.organizationId,
        req.params.knowledgeBaseId as string,
      );
      sendSuccess(res, docs);
    },
  );

  router.post(
    "/:knowledgeBaseId/documents",
    requireRole("owner", "admin"),
    validateRequest({ params: kbParamsSchema }),
    upload.single("file"),
    async (req: Request, res: Response) => {
      if (!req.file) {
        throw validationError("File field 'file' is required.");
      }

      const title = typeof req.body?.title === "string" ? req.body.title : undefined;
      const doc = await params.knowledgeBaseService.uploadFileDocument(
        req.tenant!.organizationId,
        req.params.knowledgeBaseId as string,
        req.auth!.userId,
        {
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          sizeBytes: req.file.size,
          buffer: req.file.buffer,
        },
        title,
        req.requestId,
      );
      sendSuccess(res, doc, 201);
    },
  );

  router.post(
    "/:knowledgeBaseId/faqs",
    requireRole("owner", "admin"),
    validateRequest({ params: kbParamsSchema, body: createFaqSchema }),
    async (req: Request, res: Response) => {
      const doc = await params.knowledgeBaseService.createFaqDocument(
        req.tenant!.organizationId,
        req.params.knowledgeBaseId as string,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, doc, 201);
    },
  );

  router.post(
    "/:knowledgeBaseId/websites",
    requireRole("owner", "admin"),
    validateRequest({ params: kbParamsSchema, body: registerWebsiteSchema }),
    async (req: Request, res: Response) => {
      const doc = await params.knowledgeBaseService.registerWebsiteDocument(
        req.tenant!.organizationId,
        req.params.knowledgeBaseId as string,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, doc, 201);
    },
  );

  router.post(
    "/:knowledgeBaseId/sync",
    requireRole("owner", "admin"),
    validateRequest({ params: kbParamsSchema }),
    async (req: Request, res: Response) => {
      const result = await params.knowledgeBaseService.syncKnowledgeBase(
        req.tenant!.organizationId,
        req.params.knowledgeBaseId as string,
        req.auth!.userId,
        req.requestId,
      );
      sendSuccess(res, result, 202);
    },
  );

  return router;
}
