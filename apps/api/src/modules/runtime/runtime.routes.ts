import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { ERROR_CODES } from "@resolveai/shared";
import { AppError } from "../../errors/app-error.js";
import { sendSuccess } from "../../http/response.js";
import type { createRequireRuntimeAuthMiddleware } from "../../middleware/runtime-auth.js";
import { validateRequest } from "../../middleware/validate.js";
import type { RuntimeService } from "./runtime.service.js";

const createSessionSchema = z.object({
  publicId: z.string().min(4).max(80),
  endUserId: z.string().min(1).max(120).optional(),
  channel: z.enum(["widget", "api", "sdk", "playground"]).optional(),
});

const chatBodySchema = z.object({
  conversationId: z.string().min(1).optional(),
  message: z.string().min(1).max(4000),
  channel: z.enum(["widget", "api", "sdk", "playground"]).optional(),
  idempotencyKey: z.string().min(1).max(128).optional(),
});

const conversationParamsSchema = z.object({
  conversationId: z.string().min(1),
});

const feedbackBodySchema = z.object({
  rating: z.enum(["positive", "negative"]),
  comment: z.string().max(1000).optional(),
});

export function createRuntimeRouter(params: {
  runtimeService: RuntimeService;
  requireRuntimeAuth: ReturnType<typeof createRequireRuntimeAuthMiddleware>;
}): Router {
  const router = Router();

  router.post(
    "/sessions",
    validateRequest({ body: createSessionSchema }),
    async (req: Request, res: Response) => {
      const origin = req.header("origin");
      const result = await params.runtimeService.createSession({
        publicId: req.body.publicId,
        origin,
        endUserId: req.body.endUserId,
        channel: req.body.channel,
      });
      sendSuccess(res, result, 201);
    },
  );

  router.post(
    "/chat",
    params.requireRuntimeAuth,
    validateRequest({ body: chatBodySchema }),
    async (req: Request, res: Response) => {
      const result = await params.runtimeService.sendChatMessage({
        organizationId: req.runtime!.organizationId,
        projectId: req.runtime!.projectId,
        endUserId: req.runtime!.endUserId,
        conversationId: req.body.conversationId,
        message: req.body.message,
        channel: req.body.channel,
        idempotencyKey: req.body.idempotencyKey,
        requestId: req.requestId,
      });
      sendSuccess(res, result);
    },
  );

  router.post(
    "/chat/stream",
    params.requireRuntimeAuth,
    validateRequest({ body: chatBodySchema }),
    async (req: Request, res: Response) => {
      const controller = new AbortController();
      req.on("close", () => {
        controller.abort();
      });

      const stream = params.runtimeService.streamChatMessage({
        organizationId: req.runtime!.organizationId,
        projectId: req.runtime!.projectId,
        endUserId: req.runtime!.endUserId,
        conversationId: req.body.conversationId,
        message: req.body.message,
        channel: req.body.channel,
        signal: controller.signal,
        requestId: req.requestId,
      });

      const iterator = stream[Symbol.asyncIterator]();
      const first = await iterator.next();

      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders?.();

      const writeEvent = (event: unknown): void => {
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify(event)}\n\n`);
        }
      };

      try {
        if (!first.done) {
          writeEvent(first.value);
        }
        while (!controller.signal.aborted) {
          const next = await iterator.next();
          if (next.done) break;
          writeEvent(next.value);
        }
      } catch (err) {
        const code = err instanceof AppError ? err.code : ERROR_CODES.INTERNAL_ERROR;
        const message =
          err instanceof AppError ? err.message : "Streaming response interrupted.";
        writeEvent({ type: "error", code, message, requestId: req.requestId });
      } finally {
        if (!res.writableEnded) {
          res.end();
        }
      }
    },
  );

  router.get(
    "/conversations/:conversationId",
    params.requireRuntimeAuth,
    validateRequest({ params: conversationParamsSchema }),
    async (req: Request, res: Response) => {
      const data = await params.runtimeService.getConversation(
        req.runtime!.organizationId,
        req.runtime!.projectId,
        req.params.conversationId as string,
      );
      sendSuccess(res, data);
    },
  );

  router.post(
    "/conversations/:conversationId/feedback",
    params.requireRuntimeAuth,
    validateRequest({ params: conversationParamsSchema, body: feedbackBodySchema }),
    async (req: Request, res: Response) => {
      const updated = await params.runtimeService.submitFeedback(
        req.runtime!.organizationId,
        req.runtime!.projectId,
        req.params.conversationId as string,
        req.body,
      );
      sendSuccess(res, updated);
    },
  );

  router.post(
    "/conversations/:conversationId/end",
    params.requireRuntimeAuth,
    validateRequest({ params: conversationParamsSchema }),
    async (req: Request, res: Response) => {
      const updated = await params.runtimeService.endConversation(
        req.runtime!.organizationId,
        req.runtime!.projectId,
        req.params.conversationId as string,
      );
      sendSuccess(res, updated);
    },
  );

  return router;
}
