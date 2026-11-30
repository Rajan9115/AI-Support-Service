import type { NextFunction, Request, Response } from "express";
import { unauthenticatedError } from "../errors/app-error.js";
import type { ProjectService } from "../modules/projects/project.service.js";
import type { ProjectRepository } from "../repositories/types.js";
import { verifyRuntimeToken } from "../security/crypto.js";

export interface RuntimeContext {
  organizationId: string;
  projectId: string;
  endUserId?: string;
  authMode: "runtime_token" | "api_key";
}

declare module "express-serve-static-core" {
  interface Request {
    runtime?: RuntimeContext;
  }
}

export function createRequireRuntimeAuthMiddleware(deps: {
  sessionSecret: string;
  projectService: ProjectService;
  projects: ProjectRepository;
}) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const apiKey = req.header("x-api-key");
    if (typeof apiKey === "string" && apiKey.length > 0) {
      const record = await deps.projectService.verifySecretApiKey(apiKey);
      if (!record) {
        next(unauthenticatedError("Invalid or revoked API key."));
        return;
      }
      const project = await deps.projects.findByIdInOrg(record.organizationId, record.projectId);
      if (!project || project.status !== "active") {
        next(unauthenticatedError("Project is inactive."));
        return;
      }
      req.runtime = {
        organizationId: record.organizationId,
        projectId: record.projectId,
        authMode: "api_key",
      };
      next();
      return;
    }

    const authHeader = req.header("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();
      const claims = await verifyRuntimeToken(token, deps.sessionSecret);
      if (!claims) {
        next(unauthenticatedError("Invalid or expired runtime session token."));
        return;
      }
      const project = await deps.projects.findByIdInOrg(claims.organizationId, claims.projectId);
      if (!project || project.status !== "active") {
        next(unauthenticatedError("Project is inactive."));
        return;
      }
      req.runtime = {
        organizationId: claims.organizationId,
        projectId: claims.projectId,
        endUserId: claims.endUserId,
        authMode: "runtime_token",
      };
      next();
      return;
    }

    next(unauthenticatedError("Runtime session token or API key is required."));
  };
}
