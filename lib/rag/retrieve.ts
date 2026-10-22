import type { JobPosting, KnowledgeBase, RankedJob } from "@/lib/domain"
import { bm25, tokenize } from "@/lib/rag/lexical"

/** Reciprocal rank fusion constant from Cormack et al.; damps the dominance of any single top rank. */
const RRF_K = 60

export const dot = (a: number[], b: number[]) =>
  a.reduce((sum, x, i) => sum + x * b[i], 0)

/** Mean of the best few chunk similarities, so one strong role outweighs a thin match spread across many. */
const TOP_CHUNKS_PER_JOB = 3

/**
 * 1-based ranks by descending score. Dense scores always rank. A BM25 score of zero means no shared term,
 * which is not a rank, so lexical ranking leaves those unranked.
 */
function ranks(scores: number[], kind: "dense" | "lexical"): (number | null)[] {
  const order = scores
    .map((s, i) => [s, i] as const)
    .sort((a, b) => b[0] - a[0])
  const out: (number | null)[] = new Array(scores.length).fill(null)
  order.forEach(([s, i], r) => {
    if (kind === "dense" || s > 0) out[i] = r + 1
  })
  return out
}

const rrf = (...rankList: (number | null)[]) =>
  rankList.reduce<number>(
    (sum, r) => sum + (r === null ? 0 : 1 / (RRF_K + r)),
    0
  )

export const jobText = (job: JobPosting, maxChars = 2000) =>
  `${job.title} at ${job.company}. ${job.tags.join(", ")}.\n${job.description}`.slice(
    0,
    maxChars
  )

export function profileTerms(kb: KnowledgeBase): string[] {
  const { profile, preferences } = kb
  return [
    ...profile.skills.flatMap((g) => g.items),
    ...profile.experience.map((e) => e.title),
    ...profile.projects.flatMap((p) => p.tech),
    ...preferences.desiredRoles,
    profile.headline,
  ].flatMap(tokenize)
}

export function rankJobs(
  kb: KnowledgeBase,
  jobs: JobPosting[],
  jobVectors: number[][]
): RankedJob[] {
  const similarity = jobVectors.map((v) => {
    const top = kb.chunks
      .map((c) => dot(c.vector, v))
      .sort((a, b) => b - a)
      .slice(0, TOP_CHUNKS_PER_JOB)
    return top.reduce((s, x) => s + x, 0) / Math.max(top.length, 1)
  })
  const lexical = bm25(jobs.map((j) => jobText(j)))(profileTerms(kb))
  const denseRanks = ranks(similarity, "dense")
  const lexicalRanks = ranks(lexical, "lexical")
  return jobs
    .map((job, i) => ({
      jobId: job.id,
      denseRank: denseRanks[i] ?? jobs.length,
      lexicalRank: lexicalRanks[i] ?? jobs.length,
      similarity: similarity[i],
      fused: rrf(denseRanks[i], lexicalRanks[i]),
    }))
    .sort((a, b) => b.fused - a.fused)
}
