import "server-only"

import type { JobPosting, Run } from "@/lib/domain"
import { query, toVector } from "@/lib/db"
import { EMBEDDING_MODEL } from "@/lib/embedding-config"

/** Reposts of one job across boards or weeks embed almost identically; distinct roles stay well below. */
const REPOST_SIMILARITY = 0.95

export const memoryKey = (job: Pick<JobPosting, "title" | "company">) =>
  `${job.company}|${job.title}`.toLowerCase().replace(/[^\p{L}\p{N}|]+/gu, "")

const companyKey = (column: string) =>
  `regexp_replace(lower(${column}), '[^[:alnum:]]', '', 'g')`

/**
 * Indices of candidates that repost a stored posting matching `filter`: the same company and title, or a
 * near-identical embedding at another company, since boards spell one company several ways. Within one company
 * the embedding says little: of the 16 stored pairs there at 0.95 or more with different titles, most were
 * different roles. The scan is exact, not the HNSW index, since a filtered index search can return nothing when
 * few rows match the filter.
 */
async function reposts(
  candidates: { job: JobPosting; vector: number[] }[],
  filter: "j.shown" | "j.verdict is not null"
): Promise<Set<number>> {
  if (!candidates.length) return new Set()
  const rows = await query<{ ord: string }>(
    `select c.ord from unnest($1::text[], $2::text[], $5::text[]) with ordinality as c(key, v, company, ord)
     where exists (select 1 from jobs j where ${filter} and j.memory_key = c.key)
        or exists (
          select 1 from jobs j where ${filter} and j.embedding_model = $4
            and ${companyKey("j.posting->>'company'")} <> ${companyKey("c.company")}
            and 1 - (j.embedding <=> c.v::vector) >= $3)`,
    [
      candidates.map((c) => memoryKey(c.job)),
      candidates.map((c) => toVector(c.vector)),
      REPOST_SIMILARITY,
      EMBEDDING_MODEL,
      candidates.map((c) => c.job.company),
    ]
  )
  return new Set(rows.map((r) => Number(r.ord) - 1))
}

export const seenStore = {
  /** Indices of candidates you saw before, or that repost one by `reposts`' rule. */
  seenBefore: (candidates: { job: JobPosting; vector: number[] }[]) =>
    reposts(candidates, "j.shown"),

  /**
   * Indices of candidates you marked before, or that repost a marked posting by `reposts`' rule. Only that
   * posting: another job at the same company is not a repost.
   */
  decidedBefore: (candidates: { job: JobPosting; vector: number[] }[]) =>
    reposts(candidates, "j.verdict is not null"),

  /** Marks the postings a run reviewed or wrote for as seen. Running it twice for one run counts the run once. */
  async markShown(run: Run, jobs: JobPosting[] = run.jobs) {
    for (const job of jobs) {
      await query(
        `update jobs set shown = true,
           first_seen_at = coalesce(first_seen_at, now()), last_seen_at = now(),
           times_seen = times_seen + case when last_run_id is distinct from $2 then 1 else 0 end,
           last_run_id = $2,
           score = coalesce($3, score),
           application_id = coalesce($4, application_id)
         where id = $1`,
        [
          job.id,
          run.id,
          run.judged[job.id]?.score ?? null,
          run.applications[job.id] ?? null,
        ]
      )
    }
  },

  /** Marks a posting you opened as seen. */
  markSeen: (jobId: string) =>
    query(
      `update jobs set shown = true, first_seen_at = coalesce(first_seen_at, now()), last_seen_at = now()
       where id = $1`,
      [jobId]
    ),

  async rememberedCount() {
    const [row] = await query<{ n: string }>(
      "select count(distinct memory_key) as n from jobs where shown"
    )
    return Number(row.n)
  },

  /** Verdicts stay: forgetting what you saw does not take back what you said about it. */
  forgetJobs: () =>
    query(
      "update jobs set shown = false, times_seen = 0, first_seen_at = null, last_seen_at = null, last_run_id = null"
    ),
}
