export interface EmbeddingResult {
  embeddings: number[][];
  model: string;
  dimensions: number;
}

export interface EmbeddingProvider {
  readonly model: string;
  readonly dimensions: number;
  embedTexts(texts: string[]): Promise<EmbeddingResult>;
}

export class DeterministicStubEmbeddingProvider implements EmbeddingProvider {
  public readonly model = "stub-embedding-v1";
  public readonly dimensions = 8;

  async embedTexts(texts: string[]): Promise<EmbeddingResult> {
    const embeddings = texts.map((text) => {
      const vec = new Array<number>(this.dimensions).fill(0);
      for (let i = 0; i < text.length; i++) {
        const idx = i % this.dimensions;
        vec[idx] = (vec[idx] ?? 0) + text.charCodeAt(i);
      }
      const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
      return vec.map((v) => Math.round((v / norm) * 10000) / 10000);
    });

    return {
      embeddings,
      model: this.model,
      dimensions: this.dimensions,
    };
  }
}
