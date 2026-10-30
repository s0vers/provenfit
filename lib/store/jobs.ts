import "server-only"

import type {
  AtsKeyword,
  JobMark,
  JobPosting,
  JobVerdict,
  PostingCheck,
  VerdictFeedback,
} from "@/lib/domain"
import { fromVector, query, toVector } from "@/lib/db"
import { EMBEDDING_MODEL } from "@/lib/embedding-config"
import type { JobRequirements } from "@/lib/requirements"
import { memoryKey } from "@/lib/store/seen"

export const jobStore = {
  /** Embedding cache: a posting whose text has not changed is never embedded twice by the same model. */
  async cachedEmbeddings(hashes: string[]): Promise<Map<string, number[]>> {
    const rows = await query<{ content_hash: string; embedding: string }>(
      `select distinct on (content_hash) content_hash, embedding::text as embedding
       from jobs where content_hash = any($1) and embedding_model = $2`,
      [hashes, EMBEDDING_MODEL]
    )
    return new Map(rows.map((r) => [r.content_hash, fromVector(r.embedding)]))
  },

  async savePostings(
    postings: { job: JobPosting; hash: string; vector: number[] }[]
  ) {
    for (const { job, hash, vector } of postings) {
      await query(
        `insert into jobs (id, memory_key, content_hash, source, posting, embedding, embedding_model)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (id) do update set content_hash = $3, posting = $5, embedding = $6, embedding_model = $7,
           fetched_at = now(), requirements = case when jobs.content_hash = $3 then jobs.requirements else null end,
           ats_terms = case when jobs.content_hash = $3 then jobs.ats_terms else null end`,
        [
          job.id,
          memoryKey(job),
          hash,
          job.source,
          job,
          toVector(vector),
          EMBEDDING_MODEL,
        ]
      )
    }
  },

  /** Saves one posting's verdict, or clears it with null. Null when no such posting is stored. */
  async setVerdict(jobId: string, verdict: JobVerdict | null, note: string) {
    const [row] = await query<{
      verdict: JobVerdict | null
      verdict_note: string | null
      application_id: string | null
    }>(
      `update jobs set verdict = $2, verdict_note = case when $2::text is null then null else nullif($3, '') end,
         verdict_at = case when $2::text is null then null else now() end
       where id = $1 returning verdict, verdict_note, application_id`,
      [jobId, verdict, note]
    )
    return row
      ? {
          verdict: row.verdict,
          note: row.verdict_note ?? "",
          applicationId: row.application_id,
        }
      : null
  },

  async verdicts(jobIds: string[]): Promise<Record<string, JobMark>> {
    const rows = await query<{
      id: string
      verdict: JobVerdict
      verdict_note: string | null
    }>(
      "select id, verdict, verdict_note from jobs where id = any($1) and verdict is not null",
      [jobIds]
    )
    return Object.fromEntries(
      rows.map((r) => [
        r.id,
        { verdict: r.verdict, note: r.verdict_note ?? "" },
      ])
    )
  },

  /** Postings marked applied or not a fit, newest first, for ranking the next search. */
  async verdictFeedback(): Promise<VerdictFeedback[]> {
    const rows = await query<{
      verdict: VerdictFeedback["verdict"]
      title: string
      company: string
      note: string | null
      embedding: string | null
    }>(
      `select verdict, posting->>'title' as title, posting->>'company' as company, verdict_note as note,
         case when embedding_model = $1 then embedding::text end as embedding
       from jobs where verdict in ('applied', 'unfit') order by verdict_at desc`,
      [EMBEDDING_MODEL]
    )
    return rows.map((r) => ({
      verdict: r.verdict,
      title: r.title,
      company: r.company,
      note: r.note ?? "",
      vector: r.embedding ? fromVector(r.embedding) : null,
    }))
  },

  /** The last check of whether each posting is still open. A posting closes once for every run that shows it. */
  savePostingChecks: (checks: { jobId: string; check: PostingCheck }[]) =>
    query(
      `update jobs j set posting_check = c.check
       from jsonb_to_recordset($1::jsonb) as c("jobId" text, "check" jsonb) where j.id = c."jobId"`,
      [JSON.stringify(checks)]
    ),
  async postingChecks(jobIds: string[]): Promise<Map<string, PostingCheck>> {
    const rows = await query<{ id: string; posting_check: PostingCheck }>(
      "select id, posting_check from jobs where id = any($1) and posting_check is not null",
      [jobIds]
    )
    return new Map(rows.map((r) => [r.id, r.posting_check]))
  },
  jobUrl: async (jobId: string) =>
    (
      await query<{ url: string }>(
        "select posting->>'url' as url from jobs where id = $1",
        [jobId]
      )
    )[0]?.url ?? null,

  setApplication: (jobId: string, applicationId: string) =>
    query("update jobs set application_id = $2 where id = $1", [
      jobId,
      applicationId,
    ]),

  async requirements(jobIds: string[]): Promise<Map<string, JobRequirements>> {
    const rows = await query<{ id: string; requirements: JobRequirements }>(
      "select id, requirements from jobs where id = any($1) and requirements is not null",
      [jobIds]
    )
    return new Map(rows.map((r) => [r.id, r.requirements]))
  },

  saveRequirements: (jobId: string, requirements: JobRequirements) =>
    query("update jobs set requirements = $2 where id = $1", [
      jobId,
      requirements,
    ]),

  atsKeywords: async (jobId: string) =>
    (
      await query<{ ats_terms: AtsKeyword[] }>(
        "select ats_terms from jobs where id = $1 and ats_terms is not null",
        [jobId]
      )
    )[0]?.ats_terms ?? null,
  saveAtsKeywords: (jobId: string, keywords: AtsKeyword[]) =>
    query("update jobs set ats_terms = $2 where id = $1", [
      jobId,
      JSON.stringify(keywords),
    ]),
}
