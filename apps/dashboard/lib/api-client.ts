export interface ApiSuccess<T> {
  success: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiFailure {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown[];
    requestId?: string;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

export interface AuthMeResponse {
  user: { id: string; email: string; name: string; status: string };
  memberships: Array<{ organizationId: string; role: string; status: string }>;
}

export interface OrganizationItem {
  id: string;
  name: string;
  slug: string;
  plan: string;
  status: string;
}

export interface ProjectItem {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  publicId: string;
  allowedOrigins: string[];
  status: "active" | "archived";
}

export interface ApiKeyItem {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  revokedAt?: string;
  createdAt: string;
}

export interface KnowledgeBaseItem {
  id: string;
  organizationId: string;
  name: string;
  description?: string;
  embeddingModel: string;
  embeddingDimensions: number;
  indexVersion: number;
  status: "active" | "archived";
  createdAt: string;
  updatedAt: string;
}

export interface ProjectKnowledgeBaseItem {
  id: string;
  organizationId: string;
  projectId: string;
  knowledgeBaseId: string;
  enabled: boolean;
}

export interface DocumentItem {
  id: string;
  knowledgeBaseId: string;
  sourceType: "file" | "website" | "faq" | "api";
  title: string;
  mimeType?: string;
  sizeBytes?: number;
  version: number;
  status: "pending" | "processing" | "completed" | "failed" | "deleted";
  errorMessage?: string;
  chunkCount: number;
  updatedAt: string;
}

export interface AgentConfigItem {
  id: string;
  projectId: string;
  name: string;
  activePromptVersionId?: string;
  modelName: string;
  temperature: number;
  maxTokens: number;
  ragTopK: number;
  ragMinScore: number;
  tone: "professional" | "friendly" | "concise" | "empathetic";
  language: string;
  enabledTools: string[];
  handoverRules: {
    allowCustomerRequest: boolean;
    minConfidenceScore: number;
    sensitiveKeywords: string[];
  };
}

export interface PromptVersionItem {
  id: string;
  version: number;
  systemPrompt: string;
  createdAt: string;
}

export interface ConversationItem {
  id: string;
  projectId: string;
  endUserId?: string;
  channel: string;
  status: "ai_active" | "handover_requested" | "human_active" | "resolved" | "closed";
  handoverReason?: string;
  assignedUserId?: string;
  lastMessageAt: string;
}

export interface MessageItem {
  id: string;
  senderType: "customer" | "ai" | "human_agent" | "system";
  senderId?: string;
  content: string;
  createdAt: string;
}

export interface TicketItem {
  id: string;
  projectId: string;
  conversationId: string;
  title: string;
  status: "open" | "in_progress" | "resolved" | "closed";
  priority: "low" | "medium" | "high" | "urgent";
  assignedUserId?: string;
  updatedAt: string;
}

export interface WebhookItem {
  id: string;
  projectId: string;
  url: string;
  description?: string;
  events: string[];
  secretPrefix: string;
  enabled: boolean;
  createdAt: string;
}

export interface WebhookDeliveryItem {
  id: string;
  webhookId: string;
  eventId: string;
  eventType: string;
  status: "pending" | "delivered" | "failed" | "dead_letter";
  attemptCount: number;
  lastHttpStatus?: number;
  lastError?: string;
  createdAt: string;
}

export interface ExternalIntegrationItem {
  id: string;
  projectId: string;
  name: string;
  description: string;
  baseUrl: string;
  allowedPaths: string[];
  method: "GET" | "POST";
  timeoutMs: number;
  maxResponseBytes: number;
  authType: "none" | "bearer" | "header";
  authHeaderName?: string;
  hasSecret: boolean;
  secretHint?: string;
  enabled: boolean;
  requiresApproval: boolean;
}

export interface AnalyticsOverviewItem {
  organizationId: string;
  projectId?: string;
  plan: "free" | "starter" | "pro" | "enterprise";
  quotas: {
    monthlyRuntimeMessages: number;
    monthlyAiTokens: number;
    monthlyToolExecutions: number;
    maxProjects: number;
    requestsPerMinute: number;
  };
  periodStart: string;
  windowDays: number;
  projectCount: number;
  usage: {
    currentPeriod: {
      runtime_message: number;
      ai_input_tokens: number;
      ai_output_tokens: number;
      ingestion_chunks: number;
      tool_execution: number;
    };
  };
  conversations: {
    total: number;
    byStatus: Record<string, number>;
    feedback: { positive: number; negative: number };
    resolutionRatePercent: number;
  };
  tickets: {
    total: number;
    byStatus: Record<string, number>;
    byPriority: Record<string, number>;
  };
  ingestion: {
    totalDocuments: number;
    completedDocuments: number;
    failedDocuments: number;
    totalChunks: number;
  };
  runtimeMetrics?: {
    httpRequestsTotal: number;
    httpDurationAvgMs: number;
    quotaRejectionsTotal: number;
    aiProviderErrorsTotal: number;
  };
}

export interface AuditLogItem {
  id: string;
  projectId?: string;
  actorType: string;
  actorId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  requestId: string;
  createdAt: string;
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
const ORG_STORAGE_KEY = "resolveai_selected_org_id";
const PROJECT_STORAGE_KEY = "resolveai_selected_project_id";

export function getSelectedOrgId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(ORG_STORAGE_KEY);
}

export function setSelectedOrgId(orgId: string | null): void {
  if (typeof window === "undefined") return;
  if (orgId) {
    window.localStorage.setItem(ORG_STORAGE_KEY, orgId);
  } else {
    window.localStorage.removeItem(ORG_STORAGE_KEY);
  }
}

export function getSelectedProjectId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(PROJECT_STORAGE_KEY);
}

export function setSelectedProjectId(projectId: string | null): void {
  if (typeof window === "undefined") return;
  if (projectId) {
    window.localStorage.setItem(PROJECT_STORAGE_KEY, projectId);
  } else {
    window.localStorage.removeItem(PROJECT_STORAGE_KEY);
  }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const orgId = getSelectedOrgId();

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(orgId ? { "X-Organization-Id": orgId } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const payload = (await res.json()) as ApiResponse<T>;
  if (!res.ok || !payload.success) {
    const message =
      !payload.success && payload.error?.message
        ? payload.error.message
        : `Request failed with status ${res.status}`;
    throw new Error(message);
  }

  return payload.data;
}
