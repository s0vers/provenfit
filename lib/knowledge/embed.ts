import path from "node:path"

import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers"

export const dimensions = 768

export type EmbeddingModel = {
  id: string
  pooling: "mean" | "cls"
  prefix: { document: string; query: string }
}

export const nomic: EmbeddingModel = {
  id: "nomic-ai/nomic-embed-text-v1.5",
  pooling: "mean",
  prefix: { document: "search_document: ", query: "search_query: " },
}

env.cacheDir = path.join(process.cwd(), ".cache", "models")

const held = globalThis as { provenfitEmbedders?: Map<string, Promise<FeatureExtractionPipeline>> }

function embedder(model: EmbeddingModel) {
  const loaded = (held.provenfitEmbedders ??= new Map())
  if (!loaded.has(model.id))
    loaded.set(
      model.id,
      (
        pipeline("feature-extraction", model.id, {
          dtype: "q8",
        }) as Promise<FeatureExtractionPipeline>
      ).catch((error) => {
        loaded.delete(model.id)
        throw error
      }),
    )
  return loaded.get(model.id)!
}

export function fitted(vector: number[]): number[] {
  if (vector.length < dimensions) throw new Error(`Expected ${dimensions}-dimension embeddings`)
  if (vector.length === dimensions) return vector
  const kept = vector.slice(0, dimensions)
  const length = Math.hypot(...kept)
  return kept.map((value) => value / length)
}

export async function embed(
  texts: string[],
  as: "document" | "query",
  model: EmbeddingModel = nomic,
): Promise<number[][]> {
  const extractor = await embedder(model)
  const vectors: number[][] = []
  for (const text of texts) {
    const output = await extractor([model.prefix[as] + text], {
      pooling: model.pooling,
      normalize: true,
    })
    vectors.push(...(output.tolist() as number[][]).map(fitted))
  }
  return vectors
}
