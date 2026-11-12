import type { Chunk, KnowledgeBase } from "@/lib/domain"

/** What the browser sees of the knowledge base: everything except the vectors. */
export type KnowledgeBaseView = Omit<KnowledgeBase, "chunks"> & {
  chunks: Chunk[]
}

export const toView = (kb: KnowledgeBase): KnowledgeBaseView => ({
  ...kb,
  chunks: kb.chunks.map((indexed) => {
    const { vector, ...chunk } = indexed
    return chunk
  }),
})
