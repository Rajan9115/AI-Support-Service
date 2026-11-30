import {
  mapHttpErrorToResolveAIError,
  ResolveAIError,
  ResolveAINetworkError,
  ResolveAIRateLimitError,
  ResolveAITimeoutError,
} from "./errors.js";
import type {
  CreateSessionInput,
  CreateSessionResponse,
  ResolveAIClientOptions,
  RetryPolicyOptions,
  RuntimeConversation,
  RuntimeConversationDetail,
  RuntimeStreamEvent,
  SendMessageInput,
  SendMessageResponse,
  SubmitFeedbackInput,
} from "./types.js";

function createIdempotencyKey(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function computeBackoffMs(
  attemptIndex: number,
  policy: Required<RetryPolicyOptions>,
  err: ResolveAIError,
): number {
  if (err instanceof ResolveAIRateLimitError && err.retryAfterSeconds !== undefined) {
    return Math.min(policy.maxDelayMs, Math.max(0, err.retryAfterSeconds * 1000));
  }
  const exponential = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** attemptIndex);
  const jitter = Math.floor(Math.random() * Math.min(100, Math.max(10, exponential * 0.2)));
  return exponential + jitter;
}

export class ResolveAIClient {
  private readonly baseUrl: string;
  private runtimeToken?: string;
  private readonly apiKey?: string;
  private readonly timeoutMs: number;
  private readonly retryPolicy: Required<RetryPolicyOptions>;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ResolveAIClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.runtimeToken = options.runtimeToken;
    this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.retryPolicy = {
      maxRetries: options.retry?.maxRetries ?? 2,
      baseDelayMs: options.retry?.baseDelayMs ?? 200,
      maxDelayMs: options.retry?.maxDelayMs ?? 5000,
    };
    this.fetchImpl = options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
  }

  setRuntimeToken(token: string | undefined): void {
    this.runtimeToken = token;
  }

  getRuntimeToken(): string | undefined {
    return this.runtimeToken;
  }

  private buildHeaders(includeAuth: boolean): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };

    if (includeAuth) {
      if (this.runtimeToken) {
        headers.Authorization = `Bearer ${this.runtimeToken}`;
      } else if (this.apiKey) {
        headers["X-API-Key"] = this.apiKey;
      }
    }

    return headers;
  }

  private async requestJson<T>(params: {
    path: string;
    method: "GET" | "POST";
    body?: unknown;
    includeAuth?: boolean;
  }): Promise<T> {
    const url = `${this.baseUrl}${params.path}`;
    const serializedBody = params.body !== undefined ? JSON.stringify(params.body) : undefined;

    for (let attempt = 0; attempt <= this.retryPolicy.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const res = await this.fetchImpl(url, {
          method: params.method,
          headers: this.buildHeaders(params.includeAuth ?? true),
          body: serializedBody,
          signal: controller.signal,
        });

        clearTimeout(timer);

        const text = await res.text();
        let parsed: unknown = null;
        if (text.length > 0) {
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = null;
          }
        }

        if (!res.ok) {
          const mapped = mapHttpErrorToResolveAIError({
            statusCode: res.status,
            body: parsed,
            headerRequestId: res.headers.get("x-request-id"),
            retryAfterHeader: res.headers.get("retry-after"),
          });
          if (mapped.retryable && attempt < this.retryPolicy.maxRetries) {
            await sleep(computeBackoffMs(attempt, this.retryPolicy, mapped));
            continue;
          }
          throw mapped;
        }

        if (
          typeof parsed !== "object" ||
          parsed === null ||
          !("success" in parsed) ||
          !(parsed as { success: boolean }).success ||
          !("data" in parsed)
        ) {
          throw new ResolveAIError({
            message: "Unexpected response format from ResolveAI API.",
            code: "INTERNAL_ERROR",
            statusCode: res.status,
            retryable: false,
          });
        }

        return (parsed as { data: T }).data;
      } catch (err) {
        clearTimeout(timer);

        if (err instanceof ResolveAIError) {
          throw err;
        }

        const isAbort =
          typeof err === "object" &&
          err !== null &&
          "name" in err &&
          (err as { name: string }).name === "AbortError";

        const sdkError = isAbort
          ? new ResolveAITimeoutError(`Request timed out after ${this.timeoutMs}ms.`, err)
          : new ResolveAINetworkError(
              err instanceof Error ? err.message : "Network request failed.",
              err,
            );

        if (attempt < this.retryPolicy.maxRetries) {
          await sleep(computeBackoffMs(attempt, this.retryPolicy, sdkError));
          continue;
        }
        throw sdkError;
      }
    }

    throw new ResolveAINetworkError("Retry budget exhausted.");
  }

  async createSession(input: CreateSessionInput): Promise<CreateSessionResponse> {
    const data = await this.requestJson<CreateSessionResponse>({
      path: "/v1/runtime/sessions",
      method: "POST",
      includeAuth: false,
      body: {
        publicId: input.publicId,
        ...(input.endUserId ? { endUserId: input.endUserId } : {}),
        channel: input.channel ?? "sdk",
      },
    });
    if (input.autoAssignToken !== false) {
      this.runtimeToken = data.token;
    }
    return data;
  }

  async sendMessage(input: SendMessageInput): Promise<SendMessageResponse> {
    const idempotencyKey = input.idempotencyKey ?? createIdempotencyKey();
    return this.requestJson<SendMessageResponse>({
      path: "/v1/runtime/chat",
      method: "POST",
      body: {
        ...(input.conversationId ? { conversationId: input.conversationId } : {}),
        message: input.message,
        channel: input.channel ?? "sdk",
        idempotencyKey,
      },
    });
  }

  async *streamMessage(
    input: Omit<SendMessageInput, "idempotencyKey"> & { signal?: AbortSignal },
  ): AsyncIterable<RuntimeStreamEvent> {
    const url = `${this.baseUrl}/v1/runtime/chat/stream`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    const onExternalAbort = () => controller.abort();
    input.signal?.addEventListener("abort", onExternalAbort, { once: true });

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          ...this.buildHeaders(true),
          Accept: "text/event-stream",
        },
        body: JSON.stringify({
          ...(input.conversationId ? { conversationId: input.conversationId } : {}),
          message: input.message,
          channel: input.channel ?? "sdk",
        }),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      input.signal?.removeEventListener("abort", onExternalAbort);
      const isAbort =
        typeof err === "object" &&
        err !== null &&
        "name" in err &&
        (err as { name: string }).name === "AbortError";
      throw isAbort
        ? new ResolveAITimeoutError(`Stream request timed out after ${this.timeoutMs}ms.`, err)
        : new ResolveAINetworkError("Failed to open runtime SSE stream.", err);
    }

    clearTimeout(timer);

    if (!response.ok || !response.body) {
      input.signal?.removeEventListener("abort", onExternalAbort);
      const text = await response.text().catch(() => "");
      let parsed: unknown = null;
      if (text.length > 0) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = null;
        }
      }
      throw mapHttpErrorToResolveAIError({
        statusCode: response.status,
        body: parsed,
        headerRequestId: response.headers.get("x-request-id"),
        retryAfterHeader: response.headers.get("retry-after"),
      });
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }
        buffer += decoder.decode(value, { stream: true });

        let boundary = buffer.indexOf("\n\n");
        while (boundary !== -1) {
          const rawEvent = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const parsedEvent = parseSseBlock(rawEvent);
          if (parsedEvent) {
            yield parsedEvent;
          }
          boundary = buffer.indexOf("\n\n");
        }
      }
      if (buffer.trim().length > 0) {
        const trailing = parseSseBlock(buffer.trim());
        if (trailing) {
          yield trailing;
        }
      }
    } finally {
      input.signal?.removeEventListener("abort", onExternalAbort);
      await reader.cancel().catch(() => undefined);
    }
  }

  async getConversation(conversationId: string): Promise<RuntimeConversationDetail> {
    return this.requestJson<RuntimeConversationDetail>({
      path: `/v1/runtime/conversations/${encodeURIComponent(conversationId)}`,
      method: "GET",
    });
  }

  async submitFeedback(
    conversationId: string,
    input: SubmitFeedbackInput,
  ): Promise<RuntimeConversation> {
    return this.requestJson<RuntimeConversation>({
      path: `/v1/runtime/conversations/${encodeURIComponent(conversationId)}/feedback`,
      method: "POST",
      body: input,
    });
  }

  async endConversation(conversationId: string): Promise<RuntimeConversation> {
    return this.requestJson<RuntimeConversation>({
      path: `/v1/runtime/conversations/${encodeURIComponent(conversationId)}/end`,
      method: "POST",
    });
  }
}

function parseSseBlock(block: string): RuntimeStreamEvent | null {
  let eventName = "message";
  const dataLines: string[] = [];

  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trim());
    }
  }

  if (dataLines.length === 0) {
    return null;
  }

  const rawJson = dataLines.join("\n");
  try {
    const payload = JSON.parse(rawJson) as Record<string, unknown>;
    if (eventName === "meta" && typeof payload.conversationId === "string") {
      return { type: "meta", conversationId: payload.conversationId };
    }
    if (eventName === "delta" && typeof payload.textDelta === "string") {
      return { type: "delta", textDelta: payload.textDelta };
    }
    if (eventName === "done") {
      return {
        type: "done",
        conversation: payload.conversation as RuntimeConversation,
        userMessage: payload.userMessage as RuntimeConversationDetail["messages"][number],
        assistantMessage: payload.assistantMessage as RuntimeConversationDetail["messages"][number],
      };
    }
    if (eventName === "error") {
      return {
        type: "error",
        code: typeof payload.code === "string" ? payload.code : "INTERNAL_ERROR",
        message: typeof payload.message === "string" ? payload.message : "Stream error.",
      };
    }
    return null;
  } catch {
    return null;
  }
}
