import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { apiEnvSchema, parseDotEnv, parseEnv, type ApiEnv } from "@resolveai/shared";

/**
 * Loads `.env` files walking upward from `cwd` to the repository root without
 * overriding variables that are already set in `targetEnv`.
 */
export function loadProcessEnvFromDotEnv(options?: {
  cwd?: string;
  targetEnv?: Record<string, string | undefined>;
  filename?: string;
  maxLevelsUp?: number;
}): string[] {
  const targetEnv = options?.targetEnv ?? process.env;
  const filename = options?.filename ?? ".env";
  const maxLevelsUp = options?.maxLevelsUp ?? 4;
  const loadedFiles: string[] = [];

  let currentDir = path.resolve(options?.cwd ?? process.cwd());
  for (let depth = 0; depth <= maxLevelsUp; depth++) {
    const envPath = path.join(currentDir, filename);
    if (existsSync(envPath)) {
      const parsed = parseDotEnv(readFileSync(envPath, "utf8"));
      for (const [key, value] of Object.entries(parsed)) {
        if (targetEnv[key] === undefined) {
          targetEnv[key] = value;
        }
      }
      loadedFiles.push(envPath);
    }

    const atRepoRoot =
      existsSync(path.join(currentDir, ".git")) ||
      existsSync(path.join(currentDir, "package-lock.json"));
    const parentDir = path.dirname(currentDir);
    if (atRepoRoot || parentDir === currentDir) {
      break;
    }
    currentDir = parentDir;
  }

  return loadedFiles;
}

export function loadApiEnv(rawEnv: Record<string, string | undefined> = process.env): ApiEnv {
  return parseEnv(apiEnvSchema, rawEnv);
}

export function getAllowedDashboardOrigins(
  env: Pick<ApiEnv, "ALLOWED_DASHBOARD_ORIGINS">,
): string[] {
  return env.ALLOWED_DASHBOARD_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0 && origin !== "*");
}
