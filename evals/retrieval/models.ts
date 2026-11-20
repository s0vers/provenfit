import {
  AutoModel,
  AutoModelForSequenceClassification,
  AutoTokenizer,
  pipeline,
  type FeatureExtractionPipeline,
  type PreTrainedModel,
  type PreTrainedTokenizer,
  type Tensor,
} from "@huggingface/transformers"

import { fitted, nomic, type EmbeddingModel } from "@/lib/knowledge/embed"

export type Runtime = { device: "cpu" | "dml"; dtype: "q8" | "fp16" | "fp32" }

export const shipped: Runtime = { device: "cpu", dtype: "q8" }

export const bulk: Runtime =
  process.env.RETRIEVAL_DEVICE === "dml"
    ? { device: "dml", dtype: (process.env.RETRIEVAL_DTYPE as Runtime["dtype"]) ?? "q8" }
    : shipped

export type Embed = (texts: string[], as: "document" | "query") => Promise<number[][]>

export type Candidate = {
  name: string
  licence: string
  params: string
  on: (runtime: Runtime) => Embed
}

const options = (runtime: Runtime) => ({
  device: runtime.device,
  dtype: runtime.dtype,
  session_options: { intraOpNumThreads: 4, interOpNumThreads: 1 },
})

const keyOf = (id: string, runtime: Runtime) => `${id}|${runtime.device}|${runtime.dtype}`

const extractors = new Map<string, Promise<FeatureExtractionPipeline>>()

const byPipeline =
  (model: EmbeddingModel) =>
  (runtime: Runtime): Embed =>
  async (texts, as) => {
    const key = keyOf(model.id, runtime)
    if (!extractors.has(key))
      extractors.set(
        key,
        pipeline(
          "feature-extraction",
          model.id,
          options(runtime),
        ) as Promise<FeatureExtractionPipeline>,
      )
    const extractor = await extractors.get(key)!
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

const loaded = new Map<
  string,
  Promise<{ tokenizer: PreTrainedTokenizer; model: PreTrainedModel }>
>()

function load(id: string, kind: "embedding" | "reranker", runtime: Runtime) {
  const key = keyOf(id, runtime)
  if (!loaded.has(key))
    loaded.set(
      key,
      Promise.all([
        AutoTokenizer.from_pretrained(id),
        (kind === "embedding" ? AutoModel : AutoModelForSequenceClassification).from_pretrained(
          id,
          options(runtime),
        ),
      ]).then(([tokenizer, model]) => ({ tokenizer, model })),
    )
  return loaded.get(key)!
}

const gemmaId = "onnx-community/embeddinggemma-300m-ONNX"
const gemmaPrefix = { document: "title: none | text: ", query: "task: search result | query: " }

const gemma =
  (runtime: Runtime): Embed =>
  async (texts, as) => {
    const { tokenizer, model } = await load(gemmaId, "embedding", runtime)
    const vectors: number[][] = []
    for (const text of texts) {
      const inputs = await tokenizer([gemmaPrefix[as] + text], { padding: true, truncation: true })
      const { sentence_embedding } = (await model(inputs)) as { sentence_embedding: Tensor }
      vectors.push(...(sentence_embedding.tolist() as number[][]).map(fitted))
    }
    return vectors
  }

export const candidates: Candidate[] = [
  { name: "nomic-embed-text-v1.5", licence: "Apache-2.0", params: "137M", on: byPipeline(nomic) },
  { name: "embeddinggemma-300m", licence: "Gemma Terms of Use", params: "308M", on: gemma },
  {
    name: "mxbai-embed-large-v1",
    licence: "Apache-2.0",
    params: "335M",
    on: byPipeline({
      id: "mixedbread-ai/mxbai-embed-large-v1",
      pooling: "cls",
      prefix: { document: "", query: "Represent this sentence for searching relevant passages: " },
    }),
  },
]

export const modelIds: Record<string, string> = {
  "nomic-embed-text-v1.5": nomic.id,
  "embeddinggemma-300m": gemmaId,
  "mxbai-embed-large-v1": "mixedbread-ai/mxbai-embed-large-v1",
}

export type Reranker = { name: string; id: string; licence: string; params: string }

export const rerankers: Reranker[] = [
  {
    name: "mxbai-rerank-base-v1",
    id: "mixedbread-ai/mxbai-rerank-base-v1",
    licence: "Apache-2.0",
    params: "184M",
  },
  {
    name: "ms-marco-MiniLM-L6-v2",
    id: "Xenova/ms-marco-MiniLM-L-6-v2",
    licence: "Apache-2.0",
    params: "23M",
  },
  {
    name: "bge-reranker-base",
    id: "Xenova/bge-reranker-base",
    licence: "MIT",
    params: "278M",
  },
]

export const reranker = rerankers[0]

export const rerankOn =
  (runtime: Runtime, chosen: Reranker = reranker) =>
  async (question: string, texts: string[]): Promise<number[]> => {
    if (!texts.length) return []
    const { tokenizer, model } = await load(chosen.id, "reranker", runtime)
    const scores: number[] = []
    for (let at = 0; at < texts.length; at += 16) {
      const batch = texts.slice(at, at + 16)
      const inputs = await tokenizer(
        batch.map(() => question),
        { text_pair: batch, padding: true, truncation: true },
      )
      const { logits } = (await model(inputs)) as { logits: Tensor }
      scores.push(...(logits.tolist() as number[][]).map(([logit]) => 1 / (1 + Math.exp(-logit))))
    }
    return scores
  }
