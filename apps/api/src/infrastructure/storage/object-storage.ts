import { createHmac } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export interface PutObjectInput {
  key: string;
  body: Buffer;
  contentType: string;
}

export interface ObjectStorageAdapter {
  putObject(input: PutObjectInput): Promise<{ key: string }>;
  getObject(key: string): Promise<Buffer>;
  deleteObject(key: string): Promise<void>;
  getSignedDownloadUrl(key: string, expiresInSeconds?: number): Promise<string>;
}

export class LocalPrivateObjectStorage implements ObjectStorageAdapter {
  private readonly rootDir: string;

  constructor(
    rootDir: string,
    private readonly signingSecret: string,
    private readonly baseUrl: string = "http://localhost:4000",
  ) {
    this.rootDir = path.resolve(rootDir);
  }

  private resolveSafePath(key: string): string {
    const normalized = key.replace(/^\/+/, "");
    const resolved = path.resolve(this.rootDir, normalized);
    if (!resolved.startsWith(this.rootDir + path.sep)) {
      throw new Error("Invalid object storage key.");
    }
    return resolved;
  }

  async putObject(input: PutObjectInput): Promise<{ key: string }> {
    const targetPath = this.resolveSafePath(input.key);
    await mkdir(path.dirname(targetPath), { recursive: true });
    await writeFile(targetPath, input.body);
    return { key: input.key };
  }

  async getObject(key: string): Promise<Buffer> {
    const targetPath = this.resolveSafePath(key);
    return readFile(targetPath);
  }

  async deleteObject(key: string): Promise<void> {
    const targetPath = this.resolveSafePath(key);
    await rm(targetPath, { force: true });
  }

  async getSignedDownloadUrl(key: string, expiresInSeconds: number = 300): Promise<string> {
    const expires = Math.floor(Date.now() / 1000) + expiresInSeconds;
    const signature = createHmac("sha256", this.signingSecret)
      .update(`${key}:${expires}`)
      .digest("hex");
    const encodedKey = encodeURIComponent(key);
    return `${this.baseUrl}/internal/storage?key=${encodedKey}&expires=${expires}&sig=${signature}`;
  }
}
