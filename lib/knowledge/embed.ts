import path from "node:path"

import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers"

// The schema's vector columns are this size. A model with another size needs a migration.
export const dimensions = 768

// nomic-embed-text was trained with these prefixes; without them a question and its answer land further apart.
const prefix = { document: "search_document: ", query: "search_query: " }

// The weights download here on first use. Docker mounts a volume at .cache so they survive a rebuild.
env.cacheDir = path.join(process.cwd(), ".cache", "models")

// Loaded once per process and kept across Next's reloads: it takes seconds to load.
const held = globalThis as { provenfitEmbedder?: Promise<FeatureExtractionPipeline> }

function embedder() {
  held.provenfitEmbedder ??= (
    pipeline("feature-extraction", "nomic-ai/nomic-embed-text-v1.5", {
      dtype: "q8",
    }) as Promise<FeatureExtractionPipeline>
  ).catch((error) => {
    // A failed download must not be remembered, or every later call would fail too.
    held.provenfitEmbedder = undefined
    throw error
  })
  return held.provenfitEmbedder
}

/**
 * Turns text into vectors on this machine, so nothing is sent to a provider. Vectors are normalized, which makes
 * cosine distance and dot product agree.
 */
export async function embed(texts: string[], as: "document" | "query"): Promise<number[][]> {
  const model = await embedder()
  const vectors: number[][] = []
  // One text per call: the quantized model's output for a text shifts with whatever else is in its batch.
  for (const text of texts) {
    const output = await model([prefix[as] + text], { pooling: "mean", normalize: true })
    vectors.push(...(output.tolist() as number[][]))
  }
  if (vectors.some((vector) => vector.length !== dimensions))
    throw new Error(`Expected ${dimensions}-dimension embeddings`)
  return vectors
}
