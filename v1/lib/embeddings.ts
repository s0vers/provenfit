import "server-only"

import path from "node:path"

import {
  env,
  pipeline,
  type FeatureExtractionPipeline,
} from "@huggingface/transformers"

import { EMBEDDING_DIMENSIONS } from "@/lib/embedding-config"
import { shared } from "@/lib/tasks/context"

/** A retrieval task, so the model can tell a short question from the document that answers it. */
type EmbeddingTask = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY"

/** nomic-embed-text was trained with these prefixes; without them, queries and documents land further apart. */
const PREFIX: Record<EmbeddingTask, string> = {
  RETRIEVAL_DOCUMENT: "search_document: ",
  RETRIEVAL_QUERY: "search_query: ",
}

env.cacheDir = path.join(process.cwd(), ".cache", "models")

const globalForModel = globalThis as unknown as {
  provenfitEmbedder?: Promise<FeatureExtractionPipeline>
}

/** Loaded once per server and kept across hot reloads: it takes seconds to load and nothing to keep. */
function embedder() {
  globalForModel.provenfitEmbedder ??= shared(
    () =>
      pipeline("feature-extraction", "nomic-ai/nomic-embed-text-v1.5", {
        dtype: "q8",
      }).catch((error) => {
        globalForModel.provenfitEmbedder = undefined
        throw error
      }) as Promise<FeatureExtractionPipeline>
  )
  return globalForModel.provenfitEmbedder
}

/** Queries and requirement lines repeat across searches; an LRU skips running the model for them again. */
const QUERY_CACHE_SIZE = 2000
const queryCache = new Map<string, number[]>()

/**
 * Embeddings computed on this machine, L2-normalized so cosine distance and dot product agree. There is no
 * provider and no quota, and the text never leaves the computer.
 */
export async function embed(
  texts: string[],
  taskType: EmbeddingTask
): Promise<number[][]> {
  if (taskType !== "RETRIEVAL_QUERY") return run(texts, taskType)
  // Hits are copied out first: a concurrent call can evict them from the LRU while the model runs.
  const vectors = new Map<string, number[]>()
  for (const t of texts) {
    const hit = queryCache.get(t)
    if (hit) vectors.set(t, hit)
  }
  const missing = [...new Set(texts.filter((t) => !vectors.has(t)))]
  if (missing.length) {
    const fresh = await run(missing, taskType)
    missing.forEach((text, i) => vectors.set(text, fresh[i]))
  }
  for (const [text, vector] of vectors) {
    queryCache.delete(text)
    queryCache.set(text, vector)
  }
  while (queryCache.size > QUERY_CACHE_SIZE)
    queryCache.delete(queryCache.keys().next().value!)
  return texts.map((t) => vectors.get(t)!)
}

async function run(
  texts: string[],
  taskType: EmbeddingTask
): Promise<number[][]> {
  const model = await embedder()
  // One text per call. The q8 model quantizes activations over the whole padded batch, so a batched vector
  // depends on its batchmates (cosine as low as 0.979 against the same text alone). Unbatched is also faster.
  const vectors: number[][] = []
  for (const text of texts) {
    const output = await model([PREFIX[taskType] + text], {
      pooling: "mean",
      normalize: true,
    })
    vectors.push(...(output.tolist() as number[][]))
  }
  if (vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS))
    throw new Error(`Expected ${EMBEDDING_DIMENSIONS}-dimension embeddings`)
  return vectors
}
