import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getAllowedDashboardOrigins, loadApiEnv, loadProcessEnvFromDotEnv } from "../config/env.js";

describe("api config validation", () => {
  it("fails fast when required config is missing", () => {
    expect(() => loadApiEnv({})).toThrowError(/Invalid environment configuration/);
  });

  it("filters out wildcard origins and trims whitespace", () => {
    const origins = getAllowedDashboardOrigins({
      ALLOWED_DASHBOARD_ORIGINS: " http://localhost:3000 , * , https://app.resolveai.io ",
    });
    expect(origins).toEqual(["http://localhost:3000", "https://app.resolveai.io"]);
  });

  it("loads root .env files from nested workspace directories without overwriting existing env vars", () => {
    const rootDir = mkdtempSync(path.join(tmpdir(), "resolveai-env-"));
    try {
      const nestedDir = path.join(rootDir, "apps", "api");
      mkdirSync(nestedDir, { recursive: true });
      writeFileSync(path.join(rootDir, "package-lock.json"), "{}\n", "utf8");
      writeFileSync(
        path.join(rootDir, ".env"),
        "MONGODB_URI=mongodb://localhost:27017/root\nREDIS_URL=redis://localhost:6379\nSESSION_SECRET=root-secret-value-at-least-32-characters\n",
        "utf8",
      );
      writeFileSync(path.join(nestedDir, ".env"), "PORT=4100\n", "utf8");

      const targetEnv: Record<string, string | undefined> = {
        REDIS_URL: "redis://override:6379",
      };
      const loaded = loadProcessEnvFromDotEnv({ cwd: nestedDir, targetEnv });

      expect(loaded).toHaveLength(2);
      expect(targetEnv.PORT).toBe("4100");
      expect(targetEnv.MONGODB_URI).toBe("mongodb://localhost:27017/root");
      expect(targetEnv.REDIS_URL).toBe("redis://override:6379");
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }
  });
});
