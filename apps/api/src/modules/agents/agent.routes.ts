import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { sendSuccess } from "../../http/response.js";
import { requireRole } from "../../middleware/auth.js";
import { validateRequest } from "../../middleware/validate.js";
import type { AgentService } from "./agent.service.js";

const projectParamsSchema = z.object({
  projectId: z.string().min(1),
});

const promptActivationParamsSchema = z.object({
  projectId: z.string().min(1),
  promptVersionId: z.string().min(1),
});

const upsertAgentSchema = z.object({
  name: z.string().min(2).max(100),
  modelName: z.string().min(1).max(100).optional(),
  temperature: z.number().min(0).max(1).optional(),
  maxTokens: z.number().int().min(64).max(4096).optional(),
  ragTopK: z.number().int().min(1).max(20).optional(),
  ragMinScore: z.number().min(0).max(1).optional(),
  tone: z.enum(["professional", "friendly", "concise", "empathetic"]).optional(),
  language: z.string().min(2).max(20).optional(),
  enabledTools: z.array(z.string().min(1)).optional(),
  handoverRules: z
    .object({
      allowCustomerRequest: z.boolean(),
      minConfidenceScore: z.number().min(0).max(1),
      sensitiveKeywords: z.array(z.string().min(1)),
    })
    .optional(),
  systemPrompt: z.string().min(5).max(10000).optional(),
});

const createPromptSchema = z.object({
  systemPrompt: z.string().min(5).max(10000),
  activate: z.boolean().optional(),
});

const configureToolSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().min(2).max(300),
  enabled: z.boolean().optional(),
  requiresApproval: z.boolean().optional(),
  timeoutMs: z.number().int().min(500).max(30000).optional(),
  allowedEndpoint: z.string().url().optional(),
});

const testAgentSchema = z.object({
  message: z.string().min(1).max(4000),
  proposedToolCalls: z
    .array(
      z.object({
        name: z.string().min(1),
        arguments: z.record(z.string(), z.unknown()),
        approved: z.boolean().optional(),
        idempotencyKey: z.string().optional(),
      }),
    )
    .optional(),
});

export function createAgentRouter(params: { agentService: AgentService }): Router {
  const router = Router({ mergeParams: true });

  router.get(
    "/",
    validateRequest({ params: projectParamsSchema }),
    async (req: Request, res: Response) => {
      const agent = await params.agentService.getAgent(
        req.tenant!.organizationId,
        req.params.projectId as string,
      );
      sendSuccess(res, agent);
    },
  );

  const upsertHandler = async (req: Request, res: Response) => {
    const agent = await params.agentService.upsertAgent(
      req.tenant!.organizationId,
      req.params.projectId as string,
      req.auth!.userId,
      req.body,
      req.requestId,
    );
    sendSuccess(res, agent);
  };

  router.post(
    "/",
    requireRole("owner", "admin"),
    validateRequest({ params: projectParamsSchema, body: upsertAgentSchema }),
    upsertHandler,
  );

  router.patch(
    "/",
    requireRole("owner", "admin"),
    validateRequest({ params: projectParamsSchema, body: upsertAgentSchema }),
    upsertHandler,
  );

  router.get(
    "/prompts",
    validateRequest({ params: projectParamsSchema }),
    async (req: Request, res: Response) => {
      const prompts = await params.agentService.listPromptVersions(
        req.tenant!.organizationId,
        req.params.projectId as string,
      );
      sendSuccess(res, prompts);
    },
  );

  router.post(
    "/prompts",
    requireRole("owner", "admin"),
    validateRequest({ params: projectParamsSchema, body: createPromptSchema }),
    async (req: Request, res: Response) => {
      const created = await params.agentService.createPromptVersion(
        req.tenant!.organizationId,
        req.params.projectId as string,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, created, 201);
    },
  );

  router.post(
    "/prompts/:promptVersionId/activate",
    requireRole("owner", "admin"),
    validateRequest({ params: promptActivationParamsSchema }),
    async (req: Request, res: Response) => {
      const updated = await params.agentService.activatePromptVersion(
        req.tenant!.organizationId,
        req.params.projectId as string,
        req.params.promptVersionId as string,
        req.auth!.userId,
        req.requestId,
      );
      sendSuccess(res, updated);
    },
  );

  router.post(
    "/tools",
    requireRole("owner", "admin"),
    validateRequest({ params: projectParamsSchema, body: configureToolSchema }),
    async (req: Request, res: Response) => {
      const configured = await params.agentService.configureToolDefinition(
        req.tenant!.organizationId,
        req.params.projectId as string,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, configured);
    },
  );

  router.post(
    "/test",
    requireRole("owner", "admin", "support_agent"),
    validateRequest({ params: projectParamsSchema, body: testAgentSchema }),
    async (req: Request, res: Response) => {
      const result = await params.agentService.runAgentTurn(
        req.tenant!.organizationId,
        req.params.projectId as string,
        req.auth!.userId,
        req.body,
        req.requestId,
      );
      sendSuccess(res, result);
    },
  );

  return router;
}
