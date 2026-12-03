import { GoogleGenAI, type Content, type FunctionDeclaration } from "@google/genai";
import {
  DEFAULT_EMBEDDING_DIMENSIONS,
  DEFAULT_GEMINI_EMBEDDING_MODEL,
  DEFAULT_GEMINI_MODEL,
} from "@resolveai/shared";
import {
  aiProviderError,
  type AiMessage,
  type AiProvider,
  type AiToolCall,
  type AiToolDeclaration,
  type GenerateTextRequest,
  type GenerateTextResponse,
  type StreamTextChunk,
} from "./ai.provider.js";
import type { EmbeddingResult } from "./embedding.provider.js";

export interface GeminiProviderOptions {
  apiKey: string;
  defaultModel?: string;
  embeddingModel?: string;
  embeddingDimensions?: number;
  defaultTimeoutMs?: number;
}

function toGeminiContents(messages: AiMessage[]): Content[] {
  return messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));
}

function toGeminiTools(tools?: AiToolDeclaration[]) {
  if (!tools || tools.length === 0) {
    return undefined;
  }
  const functionDeclarations: FunctionDeclaration[] = tools.map((t) => ({
    name: t.name,
    description: t.description,
    parametersJsonSchema: t.parametersJsonSchema,
  }));
  return [{ functionDeclarations }];
}

function normalizeToolCalls(
  calls?: Array<{ name?: string; args?: Record<string, unknown> }>,
): AiToolCall[] {
  if (!calls || calls.length === 0) {
    return [];
  }
  return calls
    .filter(
      (c): c is { name: string; args?: Record<string, unknown> } => typeof c.name === "string",
    )
    .map((c) => ({
      name: c.name,
      arguments: c.args && typeof c.args === "object" ? c.args : {},
    }));
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(aiProviderError("AI provider request timed out.", { retryable: true }));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function mapGeminiError(err: unknown): never {
  if (err instanceof Error && err.name === "AppError") {
    throw err;
  }
  const status =
    typeof (err as { status?: unknown })?.status === "number"
      ? (err as { status: number }).status
      : undefined;
  const retryable = status === undefined || status === 429 || status >= 500;
  throw aiProviderError("AI provider request failed.", { retryable, cause: err });
}

export class GeminiAiProvider implements AiProvider {
  public readonly providerName = "gemini";
  public readonly defaultModel: string;
  public readonly model: string;
  public readonly dimensions: number;
  private readonly client: GoogleGenAI;
  private readonly defaultTimeoutMs: number;

  constructor(options: GeminiProviderOptions) {
    if (!options.apiKey) {
      throw aiProviderError("GEMINI_API_KEY is required to initialize GeminiAiProvider.", {
        retryable: false,
      });
    }
    this.client = new GoogleGenAI({ apiKey: options.apiKey });
    this.defaultModel = options.defaultModel ?? DEFAULT_GEMINI_MODEL;
    this.model = options.embeddingModel ?? DEFAULT_GEMINI_EMBEDDING_MODEL;
    this.dimensions = options.embeddingDimensions ?? DEFAULT_EMBEDDING_DIMENSIONS;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 20_000;
  }

  async embedTexts(texts: string[]): Promise<EmbeddingResult> {
    if (texts.length === 0) {
      return { embeddings: [], model: this.model, dimensions: this.dimensions };
    }

    try {
      const response = await withTimeout(
        this.client.models.embedContent({
          model: this.model,
          contents: texts,
          config: {
            outputDimensionality: this.dimensions,
          },
        }),
        this.defaultTimeoutMs,
      );

      const embeddings = (response.embeddings ?? []).map((e) => {
        if (!Array.isArray(e.values) || e.values.length !== this.dimensions) {
          throw aiProviderError("Embedding dimension mismatch from Gemini provider.", {
            retryable: false,
          });
        }
        return e.values;
      });

      if (embeddings.length !== texts.length) {
        throw aiProviderError("Embedding count mismatch from Gemini provider.", {
          retryable: true,
        });
      }

      return {
        embeddings,
        model: this.model,
        dimensions: this.dimensions,
      };
    } catch (err) {
      return mapGeminiError(err);
    }
  }

  async generateText(request: GenerateTextRequest): Promise<GenerateTextResponse> {
    const startMs = Date.now();
    const model = request.model ?? this.defaultModel;
    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;

    try {
      const response = await withTimeout(
        this.client.models.generateContent({
          model,
          contents: toGeminiContents(request.messages),
          config: {
            systemInstruction: request.systemInstruction,
            temperature: request.temperature ?? 0.2,
            maxOutputTokens: request.maxOutputTokens ?? 1024,
            tools: toGeminiTools(request.tools),
          },
        }),
        timeoutMs,
      );

      const text = typeof response.text === "string" ? response.text : "";
      const toolCalls = normalizeToolCalls(
        response.functionCalls as Array<{ name?: string; args?: Record<string, unknown> }>,
      );

      if (!text && toolCalls.length === 0) {
        throw aiProviderError("AI provider returned an empty response.", { retryable: true });
      }

      return {
        text,
        toolCalls,
        provider: this.providerName,
        model,
        usage: {
          inputTokens: response.usageMetadata?.promptTokenCount ?? 0,
          outputTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
          totalTokens: response.usageMetadata?.totalTokenCount ?? 0,
        },
        latencyMs: Date.now() - startMs,
      };
    } catch (err) {
      return mapGeminiError(err);
    }
  }

  async *streamText(request: GenerateTextRequest): AsyncIterable<StreamTextChunk> {
    const model = request.model ?? this.defaultModel;
    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;

    try {
      const stream = await withTimeout(
        this.client.models.generateContentStream({
          model,
          contents: toGeminiContents(request.messages),
          config: {
            systemInstruction: request.systemInstruction,
            temperature: request.temperature ?? 0.2,
            maxOutputTokens: request.maxOutputTokens ?? 1024,
            tools: toGeminiTools(request.tools),
          },
        }),
        timeoutMs,
      );

      for await (const chunk of stream) {
        const delta = typeof chunk.text === "string" ? chunk.text : "";
        if (delta) {
          yield { textDelta: delta, done: false };
        }
      }

      yield { textDelta: "", done: true };
    } catch (err) {
      mapGeminiError(err);
    }
  }
}
