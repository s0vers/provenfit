import type { JobPosting, SearchCriteria } from "@/lib/domain"
import {
  eligibility,
  locationTerms,
  matchesLocation,
  type Eligibility,
  type Home,
} from "@/lib/eligibility"
import { FUNNEL } from "@/lib/funnel"
import { bm25 } from "@/lib/rag/lexical"
import { memoryKey } from "@/lib/store"

/**
 * Titles of postings that collect applications for no open job: talent pools, expressions of interest, general
 * and open applications, "don't see a role?" forms. Built from issue #38 and the stored ATS titles; a real role
 * that only asks for other cities ("Don't see your city?") stays.
 */
const NOT_A_JOB =
  /\b(expression of interest|talent (pool|community|network|pipeline)|general (applications?|interest)|(open|spontaneous|speculative|unsolicited) applications?|interest form|register your interest|future (opportunit(y|ies)|roles?)|didn.?t find|no open roles?)\b|\bdon.?t see (?!your (city|location|country))/i

export const isNotAJob = (title: string) => NOT_A_JOB.test(title)

/**
 * Drops reposts, postings that are not jobs, and postings the hard filters rule out, including any that cannot
 * hire where the candidate lives, then keeps the postings that share the most terms with the titles searched for,
 * up to the funnel's ceiling. Eligibility runs before that cut, so postings the candidate could never take cannot
 * crowd out the ones they can. Dedupe keys on title, company, and location.
 */
export function prepareJobs(
  jobs: JobPosting[],
  criteria: SearchCriteria,
  titles: string[],
  home: Home | null
) {
  const seen = new Set<string>()
  const terms = locationTerms(criteria.location)
  const where = new Map<string, Eligibility>()
  let ineligible = 0
  let nonJobs = 0
  // Web search often finds a board's own posting; the board's copy has the full description, so it goes first.
  const boardsFirst = [...jobs].sort(
    (a, b) => Number(a.source === "web") - Number(b.source === "web")
  )
  const kept = boardsFirst.filter((job) => {
    const keys = [
      memoryKey(job),
      job.url
        .replace(/^https?:\/\/(www\.)?/, "")
        .replace(/[/?#]+$/, "")
        .toLowerCase(),
    ]
    if (keys.some((key) => seen.has(key))) return false
    for (const key of keys) seen.add(key)
    if (isNotAJob(job.title)) {
      nonJobs++
      return false
    }
    if (criteria.remoteOnly && !job.remote) return false
    if (!matchesLocation(job, terms)) return false
    if (job.description.length <= 80) return false
    if (!criteria.onlyEligible || !home) return true
    const verdict = eligibility(job, home)
    if (verdict.verdict === "ineligible") {
      ineligible++
      return false
    }
    where.set(job.id, {
      verdict: verdict.verdict,
      reason:
        verdict.verdict === "eligible"
          ? verdict.reason
          : "Unclear where it hires",
    })
    return true
  })
  const relevance = bm25(
    kept.map(
      (j) =>
        `${j.title} ${j.title} ${j.tags.join(" ")} ${j.description.slice(0, 1500)}`
    )
  )(titles)
  // Postings known to hire where the candidate lives go first, so vague "Remote" listings cannot fill the cut.
  const certain = (job: JobPosting) =>
    where.get(job.id)?.verdict === "eligible" ? 0 : 1
  const top = kept
    .map((job, i) => ({ job, relevance: relevance[i] }))
    .sort(
      (a, b) =>
        certain(a.job) - certain(b.job) ||
        b.relevance - a.relevance ||
        b.job.postedAt.localeCompare(a.job.postedAt)
    )
    .slice(0, FUNNEL.ranked)
    .map(({ job }) => job)
  return { jobs: top, ineligible, nonJobs, where }
}
