export interface TextChunk {
  chunkIndex: number;
  content: string;
  tokenCount: number;
}

export interface ChunkOptions {
  targetTokens?: number;
  overlapTokens?: number;
}

export function estimateTokenCount(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words * 1.33));
}

export function chunkText(rawText: string, options: ChunkOptions = {}): TextChunk[] {
  const targetTokens = options.targetTokens ?? 700;
  const overlapTokens = Math.min(options.overlapTokens ?? 100, Math.floor(targetTokens / 2));

  const words = rawText.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [];
  }

  const maxWords = Math.max(1, Math.floor(targetTokens / 1.33));
  const overlapWords = Math.max(0, Math.floor(overlapTokens / 1.33));
  const step = Math.max(1, maxWords - overlapWords);

  const chunks: TextChunk[] = [];
  let start = 0;
  let chunkIndex = 0;

  while (start < words.length) {
    const slice = words.slice(start, start + maxWords);
    const content = slice.join(" ");
    chunks.push({
      chunkIndex,
      content,
      tokenCount: estimateTokenCount(content),
    });

    if (start + maxWords >= words.length) {
      break;
    }
    start += step;
    chunkIndex += 1;
  }

  return chunks;
}
