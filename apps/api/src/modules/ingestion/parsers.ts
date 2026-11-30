import * as cheerio from "cheerio";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import { ERROR_CODES } from "@resolveai/shared";
import { AppError } from "../../errors/app-error.js";

export function ingestionFailedError(message: string, cause?: unknown): AppError {
  return new AppError({
    code: ERROR_CODES.INGESTION_FAILED,
    message,
    statusCode: 422,
    retryable: false,
    cause,
  });
}

export function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/\t/g, " ")
    .replace(/[ ]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function parseFileBuffer(params: {
  buffer: Buffer;
  mimeType?: string;
  title: string;
}): Promise<string> {
  const mime = (params.mimeType ?? "").toLowerCase();
  const ext = params.title.toLowerCase();

  let extracted = "";
  try {
    if (mime === "application/pdf" || ext.endsWith(".pdf")) {
      const parser = new PDFParse({ data: params.buffer });
      try {
        const result = await parser.getText();
        extracted = result.text;
      } finally {
        await parser.destroy().catch(() => undefined);
      }
    } else if (
      mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
      ext.endsWith(".docx")
    ) {
      const result = await mammoth.extractRawText({ buffer: params.buffer });
      extracted = result.value;
    } else {
      extracted = params.buffer.toString("utf-8");
    }
  } catch (err) {
    throw ingestionFailedError("Failed to parse uploaded document.", err);
  }

  const normalized = normalizeText(extracted);
  if (!normalized) {
    throw ingestionFailedError("Document contains no extractable text.");
  }
  return normalized;
}

export function parseHtmlDocument(html: string): { title: string; text: string; links: string[] } {
  const $ = cheerio.load(html);
  $("script, style, noscript, svg").remove();

  const title = normalizeText($("title").first().text());
  const links: string[] = [];
  $("a[href]").each((_idx, el) => {
    const href = $(el).attr("href");
    if (href) links.push(href);
  });

  const text = normalizeText($("body").text());
  return { title, text, links };
}
