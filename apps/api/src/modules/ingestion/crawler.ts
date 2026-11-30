import { safeFetchWithRedirects, type SafeFetchOptions } from "../../security/ssrf-guard.js";
import { parseHtmlDocument } from "./parsers.js";

export interface CrawledPage {
  url: string;
  title: string;
  text: string;
}

export interface CrawlOptions extends SafeFetchOptions {
  maxPages?: number;
  maxDepth?: number;
}

export async function crawlWebsite(
  startUrl: string,
  options: CrawlOptions = {},
): Promise<CrawledPage[]> {
  const maxPages = options.maxPages ?? 10;
  const maxDepth = options.maxDepth ?? 2;

  const startParsed = new URL(startUrl);
  const visited = new Set<string>();
  const queue: Array<{ url: string; depth: number }> = [{ url: startParsed.toString(), depth: 0 }];
  const pages: CrawledPage[] = [];

  while (queue.length > 0 && pages.length < maxPages) {
    const current = queue.shift()!;
    if (visited.has(current.url)) continue;
    visited.add(current.url);

    const res = await safeFetchWithRedirects(current.url, options);
    const parsed = parseHtmlDocument(res.body);

    if (parsed.text) {
      pages.push({
        url: res.finalUrl,
        title: parsed.title || res.finalUrl,
        text: parsed.text,
      });
    }

    if (current.depth < maxDepth) {
      for (const href of parsed.links) {
        try {
          const nextUrl = new URL(href, res.finalUrl);
          nextUrl.hash = "";
          if (nextUrl.origin === startParsed.origin && !visited.has(nextUrl.toString())) {
            queue.push({ url: nextUrl.toString(), depth: current.depth + 1 });
          }
        } catch {
          // Ignore malformed relative links
        }
      }
    }
  }

  return pages;
}
