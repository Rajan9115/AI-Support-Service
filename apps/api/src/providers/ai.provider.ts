import { ERROR_CODES } from "@resolveai/shared";
import { AppError } from "../errors/app-error.js";
import type { EmbeddingProvider } from "./embedding.provider.js";

export type AiRole = "system" | "user" | "assistant" | "tool";

export interface AiMessage {
  role: AiRole;
  content: string;
  toolName?: string;
}

export interface AiToolDeclaration {
  name: string;
  description: string;
  parametersJsonSchema: Record<string, unknown>;
}

export interface AiToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface AiTokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface GenerateTextRequest {
  systemInstruction: string;
  messages: AiMessage[];
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
  tools?: AiToolDeclaration[];
  timeoutMs?: number;
}

export interface GenerateTextResponse {
  text: string;
  toolCalls: AiToolCall[];
  provider: string;
  model: string;
  usage: AiTokenUsage;
  latencyMs: number;
}

export interface StreamTextChunk {
  textDelta: string;
  done: boolean;
  usage?: AiTokenUsage;
}

export interface AiProvider extends EmbeddingProvider {
  readonly providerName: string;
  readonly defaultModel: string;
  generateText(request: GenerateTextRequest): Promise<GenerateTextResponse>;
  streamText(request: GenerateTextRequest): AsyncIterable<StreamTextChunk>;
}

export function aiProviderError(
  message: string,
  options: { retryable?: boolean; cause?: unknown } = {},
): AppError {
  return new AppError({
    code: ERROR_CODES.AI_PROVIDER_ERROR,
    message,
    statusCode: 502,
    retryable: options.retryable ?? true,
    cause: options.cause,
  });
}
