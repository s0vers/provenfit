import path from "node:path"

import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers"

export const dimensions = 768

const prefix = { document: "search_document: ", query: "search_query: " }

env.cacheDir = path.join(process.cwd(), ".cache", "models")

type EmbedderState = "idle" | "loading" | "ready" | "failed"

const held = globalThis as {
  provenfitEmbedder?: Promise<FeatureExtractionPipeline>
  provenfitEmbedderState?: EmbedderState
}

function embedder() {
  if (!held.provenfitEmbedder) {
    held.provenfitEmbedderState = "loading"
    held.provenfitEmbedder = (
      pipeline("feature-extraction", "nomic-ai/nomic-embed-text-v1.5", {
        dtype: "q8",
      }) as Promise<FeatureExtractionPipeline>
    ).then(
      (model) => {
        held.provenfitEmbedderState = "ready"
        return model
      },
      (error) => {
        held.provenfitEmbedder = undefined
        held.provenfitEmbedderState = "failed"
        throw error
      },
    )
  }
  return held.provenfitEmbedder
}

export async function loadEmbedder() {
  await embedder()
}

export const embedderState = (): EmbedderState => held.provenfitEmbedderState ?? "idle"

export async function embed(texts: string[], as: "document" | "query"): Promise<number[][]> {
  const model = await embedder()
  const vectors: number[][] = []
  for (const text of texts) {
    const output = await model([prefix[as] + text], { pooling: "mean", normalize: true })
    vectors.push(...(output.tolist() as number[][]))
  }
  if (vectors.some((vector) => vector.length !== dimensions))
    throw new Error(`Expected ${dimensions}-dimension embeddings`)
  return vectors
}
