import path from "node:path";
import { validationError } from "../errors/app-error.js";

export const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export type AllowedFileType = "pdf" | "docx" | "txt";

const EXTENSION_TO_TYPE: Record<string, AllowedFileType> = {
  ".pdf": "pdf",
  ".docx": "docx",
  ".txt": "txt",
};

const ALLOWED_MIMES: Record<AllowedFileType, string[]> = {
  pdf: ["application/pdf"],
  docx: [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/zip",
    "application/octet-stream",
  ],
  txt: ["text/plain", "text/markdown"],
};

function hasPdfSignature(buffer: Buffer): boolean {
  return buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-";
}

function hasDocxSignature(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  );
}

function isValidPlainText(buffer: Buffer): boolean {
  if (buffer.length === 0) return false;
  if (buffer.includes(0x00)) return false;
  return true;
}

export function validateUploadedFile(input: {
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  buffer: Buffer;
}): { fileType: AllowedFileType; normalizedExtension: string } {
  if (input.sizeBytes <= 0 || input.buffer.length === 0) {
    throw validationError("Uploaded file is empty.");
  }

  if (input.sizeBytes > MAX_UPLOAD_SIZE_BYTES || input.buffer.length > MAX_UPLOAD_SIZE_BYTES) {
    throw validationError(
      `Uploaded file exceeds maximum allowed size of ${MAX_UPLOAD_SIZE_BYTES} bytes.`,
    );
  }

  const ext = path.extname(input.originalName).toLowerCase();
  const fileType = EXTENSION_TO_TYPE[ext];
  if (!fileType) {
    throw validationError("Unsupported file extension. Allowed extensions: .pdf, .docx, .txt.");
  }

  const allowedMimes = ALLOWED_MIMES[fileType];
  if (!allowedMimes.includes(input.mimeType.toLowerCase())) {
    throw validationError(`Invalid MIME type '${input.mimeType}' for ${ext} file.`);
  }

  if (fileType === "pdf" && !hasPdfSignature(input.buffer)) {
    throw validationError("File signature does not match a valid PDF document.");
  }

  if (fileType === "docx" && !hasDocxSignature(input.buffer)) {
    throw validationError("File signature does not match a valid DOCX document.");
  }

  if (fileType === "txt" && !isValidPlainText(input.buffer)) {
    throw validationError("File content is not valid plain text.");
  }

  return { fileType, normalizedExtension: ext };
}
