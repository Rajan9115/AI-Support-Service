import { describe, expect, it } from "vitest";
import {
  apiEnvSchema,
  DEFAULT_EMBEDDING_DIMENSIONS,
  DEFAULT_GEMINI_EMBEDDING_MODEL,
  DEFAULT_GEMINI_MODEL,
  ERROR_CODES,
  parseDotEnv,
  parseEnv,
} from "../index.js";

describe("shared foundation", () => {
  it("validates valid api environment configuration", () => {
    const parsed = parseEnv(apiEnvSchema, {
      NODE_ENV: "test",
      PORT: "4000",
      MONGODB_URI: "mongodb://localhost:27017/resolveai_test",
      REDIS_URL: "redis://localhost:6379",
      SESSION_SECRET: "a-very-long-test-session-secret-32-chars",
    });

    expect(parsed.PORT).toBe(4000);
    expect(parsed.NODE_ENV).toBe("test");
    expect(parsed.GEMINI_MODEL).toBe(DEFAULT_GEMINI_MODEL);
    expect(parsed.GEMINI_EMBEDDING_MODEL).toBe(DEFAULT_GEMINI_EMBEDDING_MODEL);
    expect(DEFAULT_EMBEDDING_DIMENSIONS).toBe(768);
  });

  it("throws a descriptive error when required environment variables are missing", () => {
    expect(() => parseEnv(apiEnvSchema, {})).toThrowError(/Invalid environment configuration/);
  });

  it("exports standard error codes", () => {
    expect(ERROR_CODES.VALIDATION_ERROR).toBe("VALIDATION_ERROR");
    expect(ERROR_CODES.INTERNAL_ERROR).toBe("INTERNAL_ERROR");
  });

  it("parses .env contents with BOM, quotes, inline URLs, and comments", () => {
    const raw = [
      "\uFEFF# comment",
      "NODE_ENV=development",
      "export PORT=4000 # trailing comment",
      'MONGODB_URI="mongodb+srv://user:p#1@cluster.example/resolveai?retryWrites=true"',
      "SINGLE='hello world'",
      "GEMINI_API_KEY=",
      "INVALID-KEY=ignored",
    ].join("\r\n");

    expect(parseDotEnv(raw)).toEqual({
      NODE_ENV: "development",
      PORT: "4000",
      MONGODB_URI: "mongodb+srv://user:p#1@cluster.example/resolveai?retryWrites=true",
      SINGLE: "hello world",
      GEMINI_API_KEY: "",
    });
  });

  it("parses .env contents with BOM, quotes, inline URLs, and comments", () => {
    const raw = [
      "\uFEFF# comment",
      "NODE_ENV=development",
      "export PORT=4000 # trailing comment",
      'MONGODB_URI="mongodb+srv://user:p#1@cluster.example/resolveai?retryWrites=true"',
      "SINGLE='hello world'",
      "GEMINI_API_KEY=",
      "INVALID-KEY=ignored",
    ].join("\r\n");

    expect(parseDotEnv(raw)).toEqual({
      NODE_ENV: "development",
      PORT: "4000",
      MONGODB_URI: "mongodb+srv://user:p#1@cluster.example/resolveai?retryWrites=true",
      SINGLE: "hello world",
      GEMINI_API_KEY: "",
    });
  });
});
