import { z } from "zod";
import type { ExternalIntegrationAuthType, ExternalIntegrationMethod } from "@resolveai/shared";
import { forbiddenError, notFoundError, validationError } from "../../errors/app-error.js";
import type {
  AuditLogRepository,
  ExternalIntegrationRecord,
  ExternalIntegrationRepository,
  ProjectRepository,
} from "../../repositories/types.js";
import { decryptSecret, encryptSecret } from "../../security/crypto.js";
import {
  assertSafePublicUrl,
  safeHttpRequestWithRedirects,
  type DnsLookupFn,
} from "../../security/ssrf-guard.js";
import type { GovernedToolRegistry } from "../agents/tool-registry.js";

export interface ExternalIntegrationPublicView {
  id: string;
  organizationId: string;
  projectId: string;
  name: string;
  description: string;
  baseUrl: string;
  allowedPaths: string[];
  method: ExternalIntegrationMethod;
  timeoutMs: number;
  maxResponseBytes: number;
  authType: ExternalIntegrationAuthType;
  authHeaderName?: string;
  hasSecret: boolean;
  secretHint?: string;
  enabled: boolean;
  requiresApproval: boolean;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ExternalIntegrationServiceDeps {
  projects: ProjectRepository;
  externalIntegrations: ExternalIntegrationRepository;
  auditLogs: AuditLogRepository;
  sessionSecret: string;
  dnsLookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
}

function toPublicIntegration(record: ExternalIntegrationRecord): ExternalIntegrationPublicView {
  return {
    id: record.id,
    organizationId: record.organizationId,
    projectId: record.projectId,
    name: record.name,
    description: record.description,
    baseUrl: record.baseUrl,
    allowedPaths: record.allowedPaths,
    method: record.method,
    timeoutMs: record.timeoutMs,
    maxResponseBytes: record.maxResponseBytes,
    authType: record.authType,
    authHeaderName: record.authHeaderName,
    hasSecret: Boolean(record.encryptedSecret),
    secretHint: record.secretHint,
    enabled: record.enabled,
    requiresApproval: record.requiresApproval,
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function normalizeAllowedPaths(paths: string[]): string[] {
  return Array.from(
    new Set(
      paths.map((raw) => {
        const trimmed = raw.trim();
        if (
          !trimmed.startsWith("/") ||
          trimmed.startsWith("//") ||
          trimmed.includes("..") ||
          trimmed.includes("\\") ||
          trimmed.includes("?") ||
          trimmed.includes("#")
        ) {
          throw validationError(
            `Allowed path '${raw}' must be a relative path starting with '/' without traversal or query fragments.`,
          );
        }
        return trimmed;
      }),
    ),
  );
}

function buildAllowlistedTargetUrl(
  baseUrl: string,
  allowedPaths: string[],
  requestedPath: string,
): string {
  const trimmedPath = requestedPath.trim();
  if (
    !trimmedPath.startsWith("/") ||
    trimmedPath.startsWith("//") ||
    trimmedPath.includes("..") ||
    trimmedPath.includes("\\") ||
    /\s/.test(trimmedPath)
  ) {
    throw forbiddenError("Integration path is invalid or contains blocked traversal sequences.");
  }

  const base = new URL(baseUrl);
  const target = new URL(trimmedPath, base);
  if (target.origin !== base.origin) {
    throw forbiddenError("Requested path resolves outside the configured base origin.");
  }

  const pathOnly = target.pathname;
  const matched = allowedPaths.some((allowed) => {
    if (allowed === "/") {
      return true;
    }
    const normalizedAllowed = allowed.endsWith("/") ? allowed.slice(0, -1) : allowed;
    return pathOnly === normalizedAllowed || pathOnly.startsWith(`${normalizedAllowed}/`);
  });

  if (!matched) {
    throw forbiddenError(`Path '${pathOnly}' is not in the integration destination allowlist.`);
  }

  return target.toString();
}

function validateAuthConfig(authType: ExternalIntegrationAuthType, authHeaderName?: string): void {
  if (authType === "header") {
    if (!authHeaderName || authHeaderName.trim().length < 2) {
      throw validationError("authHeaderName is required when authType is 'header'.");
    }
    const lower = authHeaderName.trim().toLowerCase();
    if (lower === "host" || lower === "content-length" || lower === "connection") {
      throw validationError(`Header '${authHeaderName}' cannot be configured for auth.`);
    }
  }
}

export class ExternalIntegrationService {
  constructor(private readonly deps: ExternalIntegrationServiceDeps) {}

  private async requireProject(organizationId: string, projectId: string): Promise<void> {
    const project = await this.deps.projects.findByIdInOrg(organizationId, projectId);
    if (!project) {
      throw notFoundError("Project not found.");
    }
  }

  async listIntegrations(
    organizationId: string,
    projectId: string,
  ): Promise<ExternalIntegrationPublicView[]> {
    await this.requireProject(organizationId, projectId);
    const items = await this.deps.externalIntegrations.listByProjectInOrg(
      organizationId,
      projectId,
    );
    return items.map(toPublicIntegration);
  }

  async createIntegration(
    organizationId: string,
    projectId: string,
    actorId: string,
    input: {
      name: string;
      description: string;
      baseUrl: string;
      allowedPaths: string[];
      method?: ExternalIntegrationMethod;
      timeoutMs?: number;
      maxResponseBytes?: number;
      authType?: ExternalIntegrationAuthType;
      authHeaderName?: string;
      secret?: string;
      enabled?: boolean;
      requiresApproval?: boolean;
    },
    requestId: string,
  ): Promise<ExternalIntegrationPublicView> {
    await this.requireProject(organizationId, projectId);
    await assertSafePublicUrl(input.baseUrl, this.deps.dnsLookup);
    const allowedPaths = normalizeAllowedPaths(input.allowedPaths);
    const authType = input.authType ?? "none";
    validateAuthConfig(authType, input.authHeaderName);

    const encryptedSecret =
      authType !== "none" && input.secret
        ? encryptSecret(input.secret, this.deps.sessionSecret)
        : undefined;
    const secretHint =
      authType !== "none" && input.secret
        ? `****${input.secret.slice(-Math.min(4, input.secret.length))}`
        : undefined;

    const created = await this.deps.externalIntegrations.create({
      organizationId,
      projectId,
      name: input.name,
      description: input.description,
      baseUrl: input.baseUrl,
      allowedPaths,
      method: input.method ?? "POST",
      timeoutMs: input.timeoutMs ?? 5000,
      maxResponseBytes: input.maxResponseBytes ?? 256 * 1024,
      authType,
      authHeaderName: input.authHeaderName?.trim(),
      encryptedSecret,
      secretHint,
      enabled: input.enabled ?? true,
      requiresApproval: input.requiresApproval ?? false,
      createdByUserId: actorId,
    });

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: "integration.created",
      resourceType: "external_integration",
      resourceId: created.id,
      metadata: {
        name: created.name,
        method: created.method,
        allowedPaths: created.allowedPaths,
      },
      requestId,
    });

    return toPublicIntegration(created);
  }

  async updateIntegration(
    organizationId: string,
    projectId: string,
    integrationId: string,
    actorId: string,
    input: {
      name?: string;
      description?: string;
      baseUrl?: string;
      allowedPaths?: string[];
      method?: ExternalIntegrationMethod;
      timeoutMs?: number;
      maxResponseBytes?: number;
      authType?: ExternalIntegrationAuthType;
      authHeaderName?: string;
      secret?: string;
      enabled?: boolean;
      requiresApproval?: boolean;
    },
    requestId: string,
  ): Promise<ExternalIntegrationPublicView> {
    await this.requireProject(organizationId, projectId);
    const existing = await this.deps.externalIntegrations.findByIdInProject(
      organizationId,
      projectId,
      integrationId,
    );
    if (!existing) {
      throw notFoundError("External integration not found.");
    }

    if (input.baseUrl) {
      await assertSafePublicUrl(input.baseUrl, this.deps.dnsLookup);
    }

    const nextAuthType = input.authType ?? existing.authType;
    const nextAuthHeaderName = input.authHeaderName ?? existing.authHeaderName;
    validateAuthConfig(nextAuthType, nextAuthHeaderName);

    const encryptedSecret =
      nextAuthType === "none"
        ? undefined
        : input.secret
          ? encryptSecret(input.secret, this.deps.sessionSecret)
          : existing.encryptedSecret;
    const secretHint =
      nextAuthType === "none"
        ? undefined
        : input.secret
          ? `****${input.secret.slice(-Math.min(4, input.secret.length))}`
          : existing.secretHint;

    const updated = await this.deps.externalIntegrations.updateByIdInProject(
      organizationId,
      projectId,
      integrationId,
      {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl } : {}),
        ...(input.allowedPaths !== undefined
          ? { allowedPaths: normalizeAllowedPaths(input.allowedPaths) }
          : {}),
        ...(input.method !== undefined ? { method: input.method } : {}),
        ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
        ...(input.maxResponseBytes !== undefined
          ? { maxResponseBytes: input.maxResponseBytes }
          : {}),
        authType: nextAuthType,
        authHeaderName: nextAuthHeaderName?.trim(),
        encryptedSecret,
        secretHint,
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.requiresApproval !== undefined
          ? { requiresApproval: input.requiresApproval }
          : {}),
      },
    );

    if (!updated) {
      throw notFoundError("External integration not found.");
    }

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: "integration.updated",
      resourceType: "external_integration",
      resourceId: updated.id,
      metadata: { enabled: updated.enabled },
      requestId,
    });

    return toPublicIntegration(updated);
  }

  async deleteIntegration(
    organizationId: string,
    projectId: string,
    integrationId: string,
    actorId: string,
    requestId: string,
  ): Promise<void> {
    await this.requireProject(organizationId, projectId);
    const deleted = await this.deps.externalIntegrations.deleteByIdInProject(
      organizationId,
      projectId,
      integrationId,
    );
    if (!deleted) {
      throw notFoundError("External integration not found.");
    }

    await this.deps.auditLogs.record({
      organizationId,
      projectId,
      actorType: "user",
      actorId,
      action: "integration.deleted",
      resourceType: "external_integration",
      resourceId: integrationId,
      requestId,
    });
  }

  async executeIntegration(
    organizationId: string,
    projectId: string,
    integrationId: string,
    actorId: string,
    input: {
      path: string;
      payload?: Record<string, unknown>;
      approved?: boolean;
    },
    requestId: string,
  ): Promise<{ status: number; ok: boolean; data: unknown }> {
    await this.requireProject(organizationId, projectId);
    const integration = await this.deps.externalIntegrations.findByIdInProject(
      organizationId,
      projectId,
      integrationId,
    );
    if (!integration) {
      throw notFoundError("External integration not found.");
    }
    if (!integration.enabled) {
      throw forbiddenError("External integration is disabled.");
    }
    if (integration.requiresApproval && !input.approved) {
      throw forbiddenError("Explicit approval is required to execute this external integration.");
    }

    return this.performRequest(integration, actorId, input, requestId);
  }

  async executeByName(
    organizationId: string,
    projectId: string,
    name: string,
    actorId: string,
    input: {
      path: string;
      payload?: Record<string, unknown>;
      approved?: boolean;
    },
    requestId: string,
  ): Promise<{ status: number; ok: boolean; data: unknown }> {
    const integration = await this.deps.externalIntegrations.findByNameInProject(
      organizationId,
      projectId,
      name,
    );
    if (!integration) {
      throw notFoundError(`External integration '${name}' not found.`);
    }
    if (!integration.enabled) {
      throw forbiddenError(`External integration '${name}' is disabled.`);
    }
    if (integration.requiresApproval && !input.approved) {
      throw forbiddenError("Explicit approval is required to execute this external integration.");
    }

    return this.performRequest(integration, actorId, input, requestId);
  }

  private async performRequest(
    integration: ExternalIntegrationRecord,
    actorId: string,
    input: { path: string; payload?: Record<string, unknown> },
    requestId: string,
  ): Promise<{ status: number; ok: boolean; data: unknown }> {
    const targetUrl = buildAllowlistedTargetUrl(
      integration.baseUrl,
      integration.allowedPaths,
      input.path,
    );

    const headers: Record<string, string> = {
      Accept: "application/json",
      "X-Request-Id": requestId,
    };

    if (integration.authType !== "none" && integration.encryptedSecret) {
      const secret = decryptSecret(integration.encryptedSecret, this.deps.sessionSecret);
      if (integration.authType === "bearer") {
        headers.Authorization = `Bearer ${secret}`;
      } else if (integration.authType === "header" && integration.authHeaderName) {
        headers[integration.authHeaderName] = secret;
      }
    }

    if (integration.method === "POST") {
      headers["Content-Type"] = "application/json";
    }

    const result = await safeHttpRequestWithRedirects(targetUrl, {
      method: integration.method,
      headers,
      body: integration.method === "POST" ? JSON.stringify(input.payload ?? {}) : undefined,
      timeoutMs: integration.timeoutMs,
      maxBytes: integration.maxResponseBytes,
      maxRedirects: 2,
      lookup: this.deps.dnsLookup,
      fetchImpl: this.deps.fetchImpl,
    });

    let data: unknown = result.body;
    if (result.contentType.toLowerCase().includes("application/json") && result.body.length > 0) {
      try {
        data = JSON.parse(result.body);
      } catch {
        data = { rawText: result.body };
      }
    }

    await this.deps.auditLogs.record({
      organizationId: integration.organizationId,
      projectId: integration.projectId,
      actorType: "user",
      actorId,
      action: "integration.executed",
      resourceType: "external_integration",
      resourceId: integration.id,
      metadata: {
        name: integration.name,
        method: integration.method,
        status: result.status,
      },
      requestId,
    });

    return {
      status: result.status,
      ok: result.ok,
      data,
    };
  }
}

export function registerExternalIntegrationTool(
  registry: GovernedToolRegistry,
  integrationService: ExternalIntegrationService,
): void {
  registry.registerTool({
    name: "external_integration",
    description: "Invoke a configured, allowlisted external API integration for this project.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        integrationName: { type: "string" },
        path: { type: "string" },
        payload: { type: "object" },
      },
      required: ["integrationName", "path"],
    },
    inputSchema: z.object({
      integrationName: z.string().min(1).max(100),
      path: z.string().min(1).max(300),
      payload: z.record(z.string(), z.unknown()).optional(),
    }),
    defaultRequiresApproval: false,
    defaultTimeoutMs: 10_000,
    async execute(args, ctx) {
      const response = await integrationService.executeByName(
        ctx.organizationId,
        ctx.projectId,
        args.integrationName as string,
        ctx.actorId,
        {
          path: args.path as string,
          payload: args.payload as Record<string, unknown> | undefined,
          approved: ctx.approved,
        },
        ctx.requestId,
      );
      return {
        status: response.status,
        ok: response.ok,
        data: response.data,
      };
    },
  });
}
