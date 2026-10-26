import type {
  JobPosting,
  KnowledgeBase,
  RankedJob,
  VerdictFeedback,
} from "@/lib/domain"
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

/**
 * Similarity where a marked posting starts to say something about another. Measured on the jobs table: 99% of
 * pairs from different companies sit below 0.80, and the pairs above it are the same kind of role. From 0.95 a
 * posting counts as a repost and is hidden anyway, so the effect grows from nothing at the floor to full there.
 */
const FEEDBACK_FLOOR = 0.8
const FEEDBACK_FULL = 0.95
/** At full strength a mark moves a posting's fused score by half: top of both rankings drops to about 60th in both. */
const FEEDBACK_STRENGTH = 0.5

const pull = (similarity: number) =>
  Math.min(
    Math.max(
      (similarity - FEEDBACK_FLOOR) / (FEEDBACK_FULL - FEEDBACK_FLOOR),
      0
    ),
    1
  )

/**
 * How far to move a posting's fused score, as a fraction, from its closest posting you marked not a fit and its
 * closest one you applied to. Ignored postings only hide.
 */
export const feedbackAdjust = (
  unfitSimilarity: number,
  appliedSimilarity: number
) => FEEDBACK_STRENGTH * (pull(appliedSimilarity) - pull(unfitSimilarity))

const companyKey = (company: string) =>
  company.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")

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
  jobVectors: number[][],
  feedback: VerdictFeedback[] = []
): RankedJob[] {
  const similarity = jobVectors.map((v) => {
    const top = kb.chunks
      .map((c) => dot(c.vector, v))
      .sort((a, b) => b - a)
      .slice(0, TOP_CHUNKS_PER_JOB)
    return top.reduce((s, x) => s + x, 0) / Math.max(top.length, 1)
  })
  const lexical = bm25(jobs.map((j) => jobText(j)))(profileTerms(kb))
  // One company's postings share its boilerplate and embed at 0.85 to 0.95 whatever the role, so only marks on
  // other companies count; otherwise one verdict would move every job the company lists.
  const closest = (i: number, verdict: VerdictFeedback["verdict"]) =>
    Math.max(
      0,
      ...feedback
        .filter(
          (f) =>
            f.verdict === verdict &&
            f.vector &&
            companyKey(f.company) !== companyKey(jobs[i].company)
        )
        .map((f) => dot(f.vector!, jobVectors[i]))
    )
  const denseRanks = ranks(similarity, "dense")
  const lexicalRanks = ranks(lexical, "lexical")
  return jobs
    .map((job, i) => {
      const adjust = feedbackAdjust(closest(i, "unfit"), closest(i, "applied"))
      return {
        jobId: job.id,
        denseRank: denseRanks[i] ?? jobs.length,
        lexicalRank: lexicalRanks[i] ?? jobs.length,
        similarity: similarity[i],
        fused: rrf(denseRanks[i], lexicalRanks[i]) * (1 + adjust),
        ...(adjust !== 0 && { feedback: adjust }),
      }
    })
    .sort((a, b) => b.fused - a.fused)
}
