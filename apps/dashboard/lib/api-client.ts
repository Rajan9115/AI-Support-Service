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

export interface ProjectItem {
  id: string;
  name: string;
  slug: string;
  publicId: string;
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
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
