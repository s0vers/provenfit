import "server-only"

import type {
  ChunkKind,
  IndexedChunk,
  JobPosting,
  KnowledgeBase,
  RequirementEvidence,
  RetrievalHit,
  Warnings,
} from "@/lib/domain"
import { embed } from "@/lib/embeddings"
import { chunkTag } from "@/lib/knowledge"
import { jobText } from "@/lib/rag/retrieve"
import { requirementsFor, type JobRequirements } from "@/lib/requirements"
import { store } from "@/lib/store"
import { fallible } from "@/lib/tasks/context"

const HITS_PER_REQUIREMENT = 3
const MAX_POOLED = 8

/** Facts that apply to every posting, whatever the search found: what the candidate wants and their rules. */
const ALWAYS_SHOWN: ChunkKind[] = ["preferences", "guidance"]
/** Past applications are not evidence of skill, and the always-shown kinds would only take a search slot. */
const NOT_SEARCHED: ChunkKind[] = ["history", ...ALWAYS_SHOWN]

export type Evidence = {
  requirements: JobRequirements | undefined
  perRequirement: RequirementEvidence[]
  pooled: RetrievalHit[]
}

/**
 * Multi-query retrieval: each requirement the posting states becomes its own hybrid search, so a narrow
 * requirement ("WCAG 2.1") finds its one chunk instead of being drowned out by the posting's overall theme.
 * Every requirement's hits are kept, ordered by summed fused score; a cut across requirements would drop the
 * one chunk that answers a single requirement, such as a degree, in favor of chunks that loosely match many.
 * A posting without extracted requirements falls back to one search over its own text.
 */
export async function gatherEvidence(
  job: JobPosting,
  jobVector: number[],
  runId?: string,
  warnings?: Warnings
): Promise<Evidence> {
  const requirements = (
    await fallible(
      "requirements",
      "requirements-missing",
      () => requirementsFor([job], runId),
      warnings
    )
  )?.get(job.id)
  if (!requirements?.requirements.length) {
    const hits = await store.search(jobVector, jobText(job, 4000), MAX_POOLED, {
      excludeKinds: NOT_SEARCHED,
    })
    return { requirements, perRequirement: [], pooled: hits }
  }
  const queries = requirements.requirements.map((r) => r.text)
  const vectors = await embed(queries, "RETRIEVAL_QUERY")
  const perRequirement = await Promise.all(
    requirements.requirements.map(async (r, i) => ({
      requirement: r.text,
      importance: r.importance,
      hits: await store.search(vectors[i], r.text, HITS_PER_REQUIREMENT, {
        excludeKinds: NOT_SEARCHED,
      }),
    }))
  )
  const pooled = new Map<string, RetrievalHit>()
  for (const { hits } of perRequirement) {
    for (const hit of hits) {
      const existing = pooled.get(hit.chunkId)
      pooled.set(
        hit.chunkId,
        existing ? { ...existing, fused: existing.fused + hit.fused } : hit
      )
    }
  }
  return {
    requirements,
    perRequirement,
    pooled: [...pooled.values()].sort((a, b) => b.fused - a.fused),
  }
}

/** Preferences and search rules always ride along so location, work authorization, and exclusions can veto a posting. */
export function evidenceBlock(kb: KnowledgeBase, ids: string[]) {
  const byId = new Map(kb.chunks.map((c) => [c.id, c]))
  const chosen = ids
    .map((id) => byId.get(id))
    .filter((c): c is IndexedChunk => !!c)
  for (const c of kb.chunks) {
    if (ALWAYS_SHOWN.includes(c.kind) && !chosen.includes(c)) chosen.push(c)
  }
  return chosen.map(chunkTag).join("\n")
}

/** The chunk id of each role in the structured profile, by its index in the experience list. */
export const roleChunkIds = (kb: KnowledgeBase) =>
  new Map(
    kb.chunks
      .filter((c) => c.experienceIndex !== undefined)
      .map((c) => [c.experienceIndex!, c.id])
  )

export function requirementsBlock(evidence: Evidence) {
  if (!evidence.perRequirement.length) return ""
  return evidence.perRequirement
    .map(
      (r, i) =>
        `R${i + 1} (${r.importance}) ${r.requirement}\n   closest evidence: ${r.hits.map((h) => h.chunkId).join(", ") || "none found"}`
    )
    .join("\n")
}
