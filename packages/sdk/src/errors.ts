import { ERROR_CODES, type ErrorCode } from "@resolveai/shared/errors";

export interface ResolveAIErrorOptions {
  message: string;
  code: ErrorCode | string;
  statusCode?: number;
  requestId?: string;
  details?: unknown;
  retryable?: boolean;
  cause?: unknown;
}

export class ResolveAIError extends Error {
  readonly code: ErrorCode | string;
  readonly statusCode?: number;
  readonly requestId?: string;
  readonly details?: unknown;
  readonly retryable: boolean;

  constructor(options: ResolveAIErrorOptions) {
    super(options.message);
    this.name = "ResolveAIError";
    this.code = options.code;
    this.statusCode = options.statusCode;
    this.requestId = options.requestId;
    this.details = options.details;
    this.retryable = options.retryable ?? false;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export class ResolveAIValidationError extends ResolveAIError {
  constructor(options: Omit<ResolveAIErrorOptions, "code" | "retryable">) {
    super({ ...options, code: ERROR_CODES.VALIDATION_ERROR, retryable: false });
    this.name = "ResolveAIValidationError";
  }
}

export class ResolveAIAuthenticationError extends ResolveAIError {
  constructor(options: Omit<ResolveAIErrorOptions, "code" | "retryable">) {
    super({ ...options, code: ERROR_CODES.UNAUTHENTICATED, retryable: false });
    this.name = "ResolveAIAuthenticationError";
  }
}

export class ResolveAIForbiddenError extends ResolveAIError {
  constructor(options: Omit<ResolveAIErrorOptions, "code" | "retryable">) {
    super({ ...options, code: ERROR_CODES.FORBIDDEN, retryable: false });
    this.name = "ResolveAIForbiddenError";
  }
}

export class ResolveAINotFoundError extends ResolveAIError {
  constructor(options: Omit<ResolveAIErrorOptions, "code" | "retryable">) {
    super({ ...options, code: ERROR_CODES.NOT_FOUND, retryable: false });
    this.name = "ResolveAINotFoundError";
  }
}

export class ResolveAIRateLimitError extends ResolveAIError {
  readonly retryAfterSeconds?: number;

  constructor(
    options: Omit<ResolveAIErrorOptions, "code" | "retryable"> & { retryAfterSeconds?: number },
  ) {
    super({ ...options, code: ERROR_CODES.RATE_LIMITED, retryable: true });
    this.name = "ResolveAIRateLimitError";
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export class ResolveAITimeoutError extends ResolveAIError {
  constructor(message: string, cause?: unknown) {
    super({
      message,
      code: ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      statusCode: 408,
      retryable: true,
      cause,
    });
    this.name = "ResolveAITimeoutError";
  }
}

export class ResolveAINetworkError extends ResolveAIError {
  constructor(message: string, cause?: unknown) {
    super({
      message,
      code: ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      retryable: true,
      cause,
    });
    this.name = "ResolveAINetworkError";
  }
}

export function isRetryableHttpStatus(statusCode: number): boolean {
  return statusCode === 408 || statusCode === 429 || statusCode >= 500;
}

export function mapHttpErrorToResolveAIError(params: {
  statusCode: number;
  body: unknown;
  headerRequestId?: string | null;
  retryAfterHeader?: string | null;
}): ResolveAIError {
  const errObj =
    typeof params.body === "object" &&
    params.body !== null &&
    "error" in params.body &&
    typeof (params.body as { error?: unknown }).error === "object" &&
    (params.body as { error?: unknown }).error !== null
      ? (
          params.body as {
            error: { code?: string; message?: string; details?: unknown; requestId?: string };
          }
        ).error
      : undefined;

  const code = errObj?.code ?? ERROR_CODES.INTERNAL_ERROR;
  const message = errObj?.message ?? `Request failed with status ${params.statusCode}.`;
  const requestId = errObj?.requestId ?? params.headerRequestId ?? undefined;
  const details = errObj?.details;

  if (params.statusCode === 400 || code === ERROR_CODES.VALIDATION_ERROR) {
    return new ResolveAIValidationError({
      message,
      statusCode: params.statusCode,
      requestId,
      details,
    });
  }
  if (params.statusCode === 401 || code === ERROR_CODES.UNAUTHENTICATED) {
    return new ResolveAIAuthenticationError({
      message,
      statusCode: params.statusCode,
      requestId,
      details,
    });
  }
  if (params.statusCode === 403 || code === ERROR_CODES.FORBIDDEN) {
    return new ResolveAIForbiddenError({
      message,
      statusCode: params.statusCode,
      requestId,
      details,
    });
  }
  if (params.statusCode === 404 || code === ERROR_CODES.NOT_FOUND) {
    return new ResolveAINotFoundError({
      message,
      statusCode: params.statusCode,
      requestId,
      details,
    });
  }
  if (params.statusCode === 429 || code === ERROR_CODES.RATE_LIMITED) {
    const parsedRetry = params.retryAfterHeader
      ? Number.parseInt(params.retryAfterHeader, 10)
      : Number.NaN;
    return new ResolveAIRateLimitError({
      message,
      statusCode: params.statusCode,
      requestId,
      details,
      retryAfterSeconds: Number.isFinite(parsedRetry) ? parsedRetry : undefined,
    });
  }

  return new ResolveAIError({
    message,
    code,
    statusCode: params.statusCode,
    requestId,
    details,
    retryable: isRetryableHttpStatus(params.statusCode),
  });
}
