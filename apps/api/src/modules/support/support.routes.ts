import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { sendSuccess } from "../../http/response.js";
import type {
  createRequireAuthMiddleware,
  createRequireTenantMiddleware,
} from "../../middleware/auth.js";
import { validateRequest } from "../../middleware/validate.js";
import type { SupportService } from "./support.service.js";

const conversationQuerySchema = z.object({
  projectId: z.string().optional(),
  status: z
    .enum(["ai_active", "handover_requested", "human_active", "resolved", "closed"])
    .optional(),
  offset: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const conversationParamsSchema = z.object({
  conversationId: z.string().min(1),
});

const handoverBodySchema = z.object({
  reason: z.string().max(500).optional(),
  assignToUserId: z.string().min(1).optional(),
  createTicketTitle: z.string().min(2).max(200).optional(),
});

const humanReplySchema = z.object({
  content: z.string().min(1).max(4000),
});

const ticketQuerySchema = z.object({
  projectId: z.string().optional(),
  status: z.enum(["open", "in_progress", "resolved", "closed"]).optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  offset: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const ticketParamsSchema = z.object({
  ticketId: z.string().min(1),
});

const createTicketSchema = z.object({
  conversationId: z.string().min(1),
  title: z.string().min(2).max(200),
  priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
});

const updateTicketSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  status: z.enum(["open", "in_progress", "resolved", "closed"]).optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
});

const assignTicketSchema = z.object({
  assignedUserId: z.string().min(1),
});

export function createSupportRouters(params: {
  supportService: SupportService;
  requireAuth: ReturnType<typeof createRequireAuthMiddleware>;
  requireTenant: ReturnType<typeof createRequireTenantMiddleware>;
}): { conversationsRouter: Router; ticketsRouter: Router } {
  const conversationsRouter = Router();
  conversationsRouter.use(params.requireAuth, params.requireTenant);

  conversationsRouter.get(
    "/",
    validateRequest({ query: conversationQuerySchema }),
    async (req: Request, res: Response) => {
      const parsed = conversationQuerySchema.parse(req.query);
      const items = await params.supportService.listConversations(
        req.tenant!.organizationId,
        parsed,
      );
      sendSuccess(res, items);
    },
  );

  conversationsRouter.get(
    "/:conversationId",
    validateRequest({ params: conversationParamsSchema }),
    async (req: Request, res: Response) => {
      const detail = await params.supportService.getConversationDetail(
        req.tenant!.organizationId,
        req.params.conversationId as string,
      );
      sendSuccess(res, detail);
    },
  );

  conversationsRouter.post(
    "/:conversationId/handover",
    validateRequest({ params: conversationParamsSchema, body: handoverBodySchema }),
    async (req: Request, res: Response) => {
      const result = await params.supportService.handoverConversation(
        req.tenant!.organizationId,
        req.params.conversationId as string,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, result);
    },
  );

  conversationsRouter.post(
    "/:conversationId/messages",
    validateRequest({ params: conversationParamsSchema, body: humanReplySchema }),
    async (req: Request, res: Response) => {
      const result = await params.supportService.sendHumanReply(
        req.tenant!.organizationId,
        req.params.conversationId as string,
        req.auth!.userId,
        req.body.content,
        req.requestId,
      );
      sendSuccess(res, result, 201);
    },
  );

  conversationsRouter.post(
    "/:conversationId/resolve",
    validateRequest({ params: conversationParamsSchema }),
    async (req: Request, res: Response) => {
      const updated = await params.supportService.resolveConversation(
        req.tenant!.organizationId,
        req.params.conversationId as string,
        req.auth!.userId,
        req.requestId,
      );
      sendSuccess(res, updated);
    },
  );

  const ticketsRouter = Router();
  ticketsRouter.use(params.requireAuth, params.requireTenant);

  ticketsRouter.get(
    "/",
    validateRequest({ query: ticketQuerySchema }),
    async (req: Request, res: Response) => {
      const parsed = ticketQuerySchema.parse(req.query);
      const items = await params.supportService.listTickets(req.tenant!.organizationId, parsed);
      sendSuccess(res, items);
    },
  );

  ticketsRouter.post(
    "/",
    validateRequest({ body: createTicketSchema }),
    async (req: Request, res: Response) => {
      const ticket = await params.supportService.createTicket(
        req.tenant!.organizationId,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, ticket, 201);
    },
  );

  ticketsRouter.get(
    "/:ticketId",
    validateRequest({ params: ticketParamsSchema }),
    async (req: Request, res: Response) => {
      const ticket = await params.supportService.getTicket(
        req.tenant!.organizationId,
        req.params.ticketId as string,
      );
      sendSuccess(res, ticket);
    },
  );

  ticketsRouter.patch(
    "/:ticketId",
    validateRequest({ params: ticketParamsSchema, body: updateTicketSchema }),
    async (req: Request, res: Response) => {
      const updated = await params.supportService.updateTicket(
        req.tenant!.organizationId,
        req.params.ticketId as string,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, updated);
    },
  );

  ticketsRouter.post(
    "/:ticketId/assign",
    validateRequest({ params: ticketParamsSchema, body: assignTicketSchema }),
    async (req: Request, res: Response) => {
      const updated = await params.supportService.assignTicket(
        req.tenant!.organizationId,
        req.params.ticketId as string,
        req.auth!.userId,
        req.body.assignedUserId,
        req.requestId,
      );
      sendSuccess(res, updated);
    },
  );

  return { conversationsRouter, ticketsRouter };
}
