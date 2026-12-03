import { z } from "zod";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GEMINI_EMBEDDING_MODEL = "gemini-embedding-001";
export const DEFAULT_EMBEDDING_DIMENSIONS = 768;

export const nodeEnvSchema = z.enum(["development", "test", "staging", "production"]);

export const apiEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema.default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  REDIS_URL: z.string().min(1, "REDIS_URL is required"),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  ALLOWED_DASHBOARD_ORIGINS: z.string().default("http://localhost:3000"),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default(DEFAULT_GEMINI_MODEL),
  GEMINI_EMBEDDING_MODEL: z.string().default(DEFAULT_GEMINI_EMBEDDING_MODEL),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  METRICS_TOKEN: z.string().optional(),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export const dashboardEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema.default("development"),
  NEXT_PUBLIC_API_BASE_URL: z.string().url().default("http://localhost:4000"),
});

export type DashboardEnv = z.infer<typeof dashboardEnvSchema>;

export function parseEnv<T extends z.ZodTypeAny>(
  schema: T,
  env: Record<string, string | undefined>,
): z.infer<T> {
  const result = schema.safeParse(env);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  return result.data;
}

const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

function parseDotEnvValue(rawValue: string): string {
  const trimmedStart = rawValue.trimStart();
  if (trimmedStart.length === 0) {
    return "";
  }

  const firstChar = trimmedStart[0];
  if (firstChar === '"' || firstChar === "'") {
    let escaped = false;
    let out = "";
    for (let i = 1; i < trimmedStart.length; i++) {
      const ch = trimmedStart[i]!;
      if (firstChar === '"' && escaped) {
        if (ch === "n") out += "\n";
        else if (ch === "r") out += "\r";
        else if (ch === "t") out += "\t";
        else out += ch;
        escaped = false;
        continue;
      }
      if (firstChar === '"' && ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === firstChar) {
        return out;
      }
      out += ch;
    }
    return trimmedStart.slice(1).trimEnd();
  }

  // Strip trailing comments preceded by whitespace while keeping inline '#' in URLs/secrets
  const commentMatch = /\s+#.*$/.exec(trimmedStart);
  const withoutComment = commentMatch ? trimmedStart.slice(0, commentMatch.index) : trimmedStart;
  return withoutComment.trim();
}

/**
 * Parses `.env` file contents into key/value pairs without mutating `process.env`.
 */
export function parseDotEnv(rawContent: string): Record<string, string> {
  const cleaned = rawContent.startsWith("\uFEFF") ? rawContent.slice(1) : rawContent;
  const parsed: Record<string, string> = {};

  for (const rawLine of cleaned.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      continue;
    }

    const line = trimmed.startsWith("export ") ? trimmed.slice(7).trimStart() : trimmed;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    if (!ENV_KEY_PATTERN.test(key)) {
      continue;
    }

    const rawValue = line.slice(eqIndex + 1);
    parsed[key] = parseDotEnvValue(rawValue);
  }

  return parsed;
}
