import dns from "node:dns/promises";
import net from "node:net";
import { forbiddenError, validationError } from "../errors/app-error.js";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split(".").map((p) => Number.parseInt(p, 10));
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
}

function isInCidr4(ip: string, base: string, maskBits: number): boolean {
  const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

export function isBlockedIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized.startsWith("::ffff:")) {
    return isBlockedIp(normalized.slice(7));
  }

  const version = net.isIP(normalized);
  if (version === 4) {
    return (
      isInCidr4(normalized, "0.0.0.0", 8) ||
      isInCidr4(normalized, "10.0.0.0", 8) ||
      isInCidr4(normalized, "100.64.0.0", 10) ||
      isInCidr4(normalized, "127.0.0.0", 8) ||
      isInCidr4(normalized, "169.254.0.0", 16) ||
      isInCidr4(normalized, "172.16.0.0", 12) ||
      isInCidr4(normalized, "192.0.0.0", 24) ||
      isInCidr4(normalized, "192.168.0.0", 16) ||
      isInCidr4(normalized, "198.18.0.0", 15) ||
      isInCidr4(normalized, "224.0.0.0", 4) ||
      isInCidr4(normalized, "240.0.0.0", 4)
    );
  }

  if (version === 6) {
    return (
      normalized === "::" ||
      normalized === "::1" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe80:") ||
      normalized.startsWith("ff")
    );
  }

  return true;
}

export type DnsLookupFn = (hostname: string) => Promise<Array<{ address: string }>>;

const defaultDnsLookup: DnsLookupFn = async (hostname) => {
  return dns.lookup(hostname, { all: true });
};

export async function assertSafePublicUrl(
  rawUrl: string,
  lookup: DnsLookupFn = defaultDnsLookup,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw validationError("Invalid URL.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw validationError("Only http and https URLs are allowed.");
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith(".local")) {
    throw forbiddenError("URL host is blocked by SSRF policy.");
  }

  if (net.isIP(hostname) !== 0) {
    if (isBlockedIp(hostname)) {
      throw forbiddenError("Target IP address is blocked by SSRF policy.");
    }
    return parsed;
  }

  const records = await lookup(hostname);
  if (records.length === 0) {
    throw validationError("Unable to resolve target hostname.");
  }

  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw forbiddenError("Resolved IP address is blocked by SSRF policy.");
    }
  }

  return parsed;
}

export interface SafeFetchOptions {
  maxRedirects?: number;
  maxBytes?: number;
  timeoutMs?: number;
  lookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
}

export interface SafeHttpRequestOptions extends SafeFetchOptions {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
}

export interface SafeHttpResponse {
  finalUrl: string;
  status: number;
  ok: boolean;
  contentType: string;
  body: string;
}

export async function safeHttpRequestWithRedirects(
  rawUrl: string,
  options: SafeHttpRequestOptions = {},
): Promise<SafeHttpResponse> {
  const maxRedirects = options.maxRedirects ?? 5;
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const lookup = options.lookup ?? defaultDnsLookup;
  const fetchImpl = options.fetchImpl ?? fetch;
  const method = options.method ?? "GET";

  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeUrl = await assertSafePublicUrl(currentUrl, lookup);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response: Response;
    try {
      response = await fetchImpl(safeUrl.toString(), {
        method,
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "ResolveAI-HttpClient/1.0",
          ...(options.headers ?? {}),
        },
        ...(method === "POST" && options.body !== undefined ? { body: options.body } : {}),
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw validationError("Redirect response missing Location header.");
      }
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > maxBytes) {
      throw validationError(`Response body exceeds maximum allowed ${maxBytes} bytes.`);
    }

    return {
      finalUrl: safeUrl.toString(),
      status: response.status,
      ok: response.ok,
      contentType: response.headers.get("content-type") ?? "text/plain",
      body: Buffer.from(arrayBuffer).toString("utf-8"),
    };
  }

  throw validationError("Too many HTTP redirects.");
}

export async function safeFetchWithRedirects(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<{ finalUrl: string; contentType: string; body: string }> {
  const result = await safeHttpRequestWithRedirects(rawUrl, {
    ...options,
    method: "GET",
    headers: { "User-Agent": "ResolveAI-Crawler/1.0" },
  });
  if (!result.ok) {
    throw validationError(`Target URL returned HTTP ${result.status}.`);
  }
  return {
    finalUrl: result.finalUrl,
    contentType: result.contentType,
    body: result.body,
  };
}
