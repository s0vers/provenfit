import type { Chunk, KnowledgeBase } from "@/lib/domain"
import { neutralizeTags } from "@/lib/text"

/** One fact as the model reads it. A fact that is not confirmed carries its status, so the model can weigh it without asserting it. */
export function chunkTag(c: Chunk) {
  const status =
    c.status === "confirmed"
      ? ""
      : ` status="${c.status}"${c.note ? ` note="${neutralizeTags(c.note).replace(/"/g, "'")}"` : ""}`
  return `<chunk id="${c.id}" kind="${c.kind}"${status}>\n${neutralizeTags(c.header)}${c.context ? `\n${neutralizeTags(c.context)}` : ""}\n${neutralizeTags(c.text)}\n</chunk>`
}

/**
 * Every fact, in the store's fixed order, so the block is byte-identical across calls and stays cached. It pays
 * for itself only where one purpose calls the model several times within the cache's five minutes, as review
 * does; the structured-output schema precedes it, so each purpose caches its own copy.
 */
export function knowledgeBlock(kb: KnowledgeBase) {
  return `CANDIDATE KNOWLEDGE BASE\n${kb.chunks.map(chunkTag).join("\n")}`
}
