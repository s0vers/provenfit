import { query } from "@/lib/db/client"
import { activeLearnings } from "@/lib/learning/learnings"

import { ageLimitDays, shelfOf } from "./list"

import type { Status } from "./requirement"
import { mentions } from "./terms"

type Match = {
  jobId: string
  title: string
  company: string
  location: string
  url: string
  source: string
  /** How close the posting is to the user's facts, from 0 to 1, after what the user has taught it. */
  rank: number
  /** Why the rank was moved by feedback or a learning, in words for the list. Null when it was not. */
  note: string | null
  /** One status per requirement once the posting has been reviewed, else null. */
  proof: Status[] | null
}

// One strong role should outweigh a thin likeness spread across many facts, so only the closest few count.
const factsCompared = 3

// How alike a posting must be to one the user rejected before that says anything about it. Measured on real postings: 99%
// of postings from different companies sit below 0.80, and from 0.95 a posting is a repost of the same job.
const rejectedFloor = 0.8
const rejectedFull = 0.95
// At full strength a rejection halves a posting's rank.
const rejectedStrength = 0.5
const avoided = 0.6
const preferred = 1.2

/** Records that a search found these postings. One it found before is left as it is. */
export async function addMatches(searchId: string, jobIds: string[]) {
  if (!jobIds.length) return
  await query(
    `insert into matches (search_id, job_id)
     select $1, * from unnest($2::uuid[]) on conflict (search_id, job_id) do nothing`,
    [searchId, jobIds],
  )
}

/** The postings a search has found. */
export async function jobsFoundBy(searchId: string) {
  const rows = await query<{ job_id: string }>("select job_id from matches where search_id = $1", [
    searchId,
  ])
  return rows.map((row) => row.job_id)
}

/**
 * Ranks the given jobs, or every job. The base is how close the posting is to the user's facts: its mean
 * likeness to the closest few. That is then moved by what the user has said: down when the posting is much like
 * one they rejected at another company, and down or up when it mentions a term of a learning they approved. Each
 * move is written to the job as a note, so the list can say why. It asks no model, so it runs after every change.
 */
export async function rankJobs(jobIds?: string[]) {
  const rows = await query<{
    id: string
    text: string
    likeness: number
    rejected_likeness: number | null
    rejected_title: string | null
    rejected_company: string | null
  }>(
    `select j.id, j.title || E'\\n' || coalesce(j.posting->>'description', '') as text,
            coalesce((select avg(one) from (
              select 1 - (c.embedding <=> j.embedding) as one
              from chunks c where c.retired_at is null
              order by c.embedding <=> j.embedding limit $2) closest), 0)::float8 as likeness,
            r.likeness::float8 as rejected_likeness, r.title as rejected_title, r.company as rejected_company
     from jobs j
     left join lateral (
       -- One company's postings share its boilerplate whatever the role, so only other companies count.
       select 1 - (rj.embedding <=> j.embedding) as likeness, rj.title, rj.company
       from feedback f
       join jobs rj on rj.id = f.subject_id
       where f.subject_kind = 'job' and f.verdict = 'unfit'
         and rj.id <> j.id and lower(rj.company) <> lower(j.company)
       order by rj.embedding <=> j.embedding limit 1
     ) r on true
     where $1::uuid[] is null or j.id = any($1)`,
    [jobIds ?? null, factsCompared],
  )
  if (!rows.length) return
  const learnings = await activeLearnings()

  const ranked = rows.map((row) => {
    let rank = row.likeness
    let note: string | null = null
    const pull = Math.min(
      Math.max(((row.rejected_likeness ?? 0) - rejectedFloor) / (rejectedFull - rejectedFloor), 0),
      1,
    )
    if (pull > 0) {
      rank *= 1 - rejectedStrength * pull
      note = `Much like ${row.rejected_title} at ${row.rejected_company}, which you said was not a fit`
    }
    for (const learning of learnings) {
      const term = learning.terms.find((one) => mentions(row.text, one))
      if (!term) continue
      rank *= learning.direction === "avoid" ? avoided : preferred
      // A learning is the user's own rule, so it is the reason shown when both apply.
      note = `Mentions "${term}": ${learning.statement}`
    }
    return { id: row.id, rank: Math.min(rank, 1), note }
  })
  await query(
    `update jobs j set rank = v.rank, note = v.note
     from unnest($1::uuid[], $2::real[], $3::text[]) as v(id, rank, note) where j.id = v.id`,
    [ranked.map((one) => one.id), ranked.map((one) => one.rank), ranked.map((one) => one.note)],
  )
}

/**
 * A search's best jobs, closest first, from those that are listed and open: not turned down, not closed, and not
 * older than the age limit unless pinned or applied for.
 */
export async function topMatches(searchId: string, limit: number): Promise<Match[]> {
  const rows = await query<Omit<Match, "jobId"> & { job_id: string }>(
    `select j.id as job_id, j.title, j.company, coalesce(j.location, '') as location, j.url, j.source,
            j.rank::float8 as rank, j.note,
            (select array_agg(one->>'status' order by position)
               from jsonb_array_elements(j.review->'requirements') with ordinality as each(one, position)) as proof
     from matches m join jobs j on j.id = m.job_id left join applications a on a.job_id = j.id
     where m.search_id = $1 and j.closed_at is null and ${shelfOf("$3")} = 'listed'
     order by j.rank desc, j.first_seen_at desc, j.id
     limit $2`,
    [searchId, limit, await ageLimitDays()],
  )
  return rows.map(({ job_id, ...match }) => ({ jobId: job_id, ...match }))
}

/** A search's best listed, open jobs that have no review yet, for the daily run to review unasked. */
export async function bestUnreviewed(searchId: string, limit: number) {
  const rows = await query<{ job_id: string }>(
    `select j.id as job_id
     from matches m join jobs j on j.id = m.job_id left join applications a on a.job_id = j.id
     where m.search_id = $1 and j.review is null and j.closed_at is null and ${shelfOf("$3")} = 'listed'
     order by j.rank desc, j.first_seen_at desc, j.id limit $2`,
    [searchId, limit, await ageLimitDays()],
  )
  return rows.map((row) => row.job_id)
}
