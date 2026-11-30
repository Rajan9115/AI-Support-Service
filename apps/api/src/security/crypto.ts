import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import argon2 from "argon2";
import { SignJWT, jwtVerify } from "jose";

export interface AccessTokenClaims {
  sub: string;
  sessionId: string;
  email: string;
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  return argon2.verify(hash, password);
}

export function generateOpaqueToken(byteLength: number = 32): string {
  return randomBytes(byteLength).toString("hex");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function generatePublicProjectId(): string {
  return `proj_pub_${randomBytes(12).toString("hex")}`;
}

export function generateProjectApiKey(): { plaintext: string; keyPrefix: string; keyHash: string } {
  const random = randomBytes(24).toString("hex");
  const plaintext = `rsk_${random}`;
  return {
    plaintext,
    keyPrefix: plaintext.slice(0, 12),
    keyHash: sha256Hex(plaintext),
  };
}

export async function signAccessToken(
  claims: AccessTokenClaims,
  secret: string,
  expiresInSeconds: number = 900,
): Promise<string> {
  const key = new TextEncoder().encode(secret);
  return new SignJWT({ sessionId: claims.sessionId, email: claims.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(`${expiresInSeconds}s`)
    .sign(key);
}

export async function verifyAccessToken(
  token: string,
  secret: string,
): Promise<AccessTokenClaims | null> {
  try {
    const key = new TextEncoder().encode(secret);
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    if (
      typeof payload.sub !== "string" ||
      typeof payload.sessionId !== "string" ||
      typeof payload.email !== "string"
    ) {
      return null;
    }
    return {
      sub: payload.sub,
      sessionId: payload.sessionId,
      email: payload.email,
    };
  } catch {
    return null;
  }
}

export interface RuntimeSessionClaims {
  organizationId: string;
  projectId: string;
  endUserId?: string;
}

export async function signRuntimeToken(
  claims: RuntimeSessionClaims,
  secret: string,
  expiresInSeconds: number = 3600,
): Promise<string> {
  const key = new TextEncoder().encode(secret);
  return new SignJWT({
    typ: "runtime",
    organizationId: claims.organizationId,
    projectId: claims.projectId,
    ...(claims.endUserId ? { endUserId: claims.endUserId } : {}),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${expiresInSeconds}s`)
    .sign(key);
}

export async function verifyRuntimeToken(
  token: string,
  secret: string,
): Promise<RuntimeSessionClaims | null> {
  try {
    const key = new TextEncoder().encode(secret);
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    if (
      payload.typ !== "runtime" ||
      typeof payload.organizationId !== "string" ||
      typeof payload.projectId !== "string"
    ) {
      return null;
    }
    return {
      organizationId: payload.organizationId,
      projectId: payload.projectId,
      ...(typeof payload.endUserId === "string" ? { endUserId: payload.endUserId } : {}),
    };
  } catch {
    return null;
  }
}

function deriveEncryptionKey(masterSecret: string): Buffer {
  return createHash("sha256").update(`${masterSecret}:resolveai-aes256gcm-v1`).digest();
}

export function encryptSecret(plaintext: string, masterSecret: string): string {
  const key = deriveEncryptionKey(masterSecret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("hex")}:${authTag.toString("hex")}:${ciphertext.toString("hex")}`;
}

export function decryptSecret(encrypted: string, masterSecret: string): string {
  const parts = encrypted.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted secret format.");
  }
  const [, ivHex, tagHex, dataHex] = parts;
  const key = deriveEncryptionKey(masterSecret);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex!, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex!, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex!, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function generateWebhookSecret(): {
  plaintext: string;
  secretPrefix: string;
  secretHash: string;
} {
  const plaintext = `whsec_${randomBytes(24).toString("hex")}`;
  return {
    plaintext,
    secretPrefix: plaintext.slice(0, 12),
    secretHash: sha256Hex(plaintext),
  };
}

export function signWebhookPayload(
  secret: string,
  timestampSeconds: number,
  rawBody: string,
): string {
  const mac = createHmac("sha256", secret).update(`${timestampSeconds}.${rawBody}`).digest("hex");
  return `t=${timestampSeconds},v1=${mac}`;
}

export function verifyWebhookSignatureHeader(params: {
  secret: string;
  signatureHeader: string;
  rawBody: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): boolean {
  const segments = params.signatureHeader.split(",").map((s) => s.trim());
  const timestampPart = segments.find((s) => s.startsWith("t="));
  const v1Part = segments.find((s) => s.startsWith("v1="));
  if (!timestampPart || !v1Part) {
    return false;
  }

  const timestamp = Number.parseInt(timestampPart.slice(2), 10);
  if (!Number.isFinite(timestamp)) {
    return false;
  }

  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = params.toleranceSeconds ?? 300;
  if (Math.abs(now - timestamp) > tolerance) {
    return false;
  }

  const expectedHex = createHmac("sha256", params.secret)
    .update(`${timestamp}.${params.rawBody}`)
    .digest("hex");
  const providedHex = v1Part.slice(3);

  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const providedBuf = Buffer.from(providedHex, "utf8");
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, providedBuf);
}
