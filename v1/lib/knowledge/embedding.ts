import "server-only"

import { createHash } from "node:crypto"

import { query, toVector } from "@/lib/db"
import type { Chunk } from "@/lib/domain"
import { EMBEDDING_MODEL } from "@/lib/embedding-config"
import { embed } from "@/lib/embeddings"
import { embeddingText } from "@/lib/rag/chunk"

/** The hash of the text a fact's vector is made from, so an unchanged fact keeps its vector. */
export const contentHash = (c: Pick<Chunk, "header" | "text">) =>
  createHash("sha256").update(embeddingText(c)).digest("hex").slice(0, 32)

export const embedFacts = (facts: Pick<Chunk, "header" | "text">[]) =>
  embed(facts.map(embeddingText), "RETRIEVAL_DOCUMENT")

/** Whether the stored vector still fits `fact`: same embedded text, same embedding model. */
export const vectorFits = (
  stored: { contentHash: string; embeddingModel: string } | undefined,
  fact: Chunk
) =>
  stored?.contentHash === contentHash(fact) &&
  stored.embeddingModel === EMBEDDING_MODEL

/** Embeds again every active fact whose vector an older embedding model made. */
export async function refreshEmbeddings() {
  const outdated = await query<{ id: string; header: string; text: string }>(
    "select id, header, text from chunks where status <> 'retired' and embedding_model <> $1",
    [EMBEDDING_MODEL]
  )
  if (!outdated.length) return
  const vectors = await embedFacts(outdated)
  for (const [i, row] of outdated.entries()) {
    await query(
      "update chunks set embedding = $2, embedding_model = $3 where id = $1",
      [row.id, toVector(vectors[i]), EMBEDDING_MODEL]
    )
  }
}
