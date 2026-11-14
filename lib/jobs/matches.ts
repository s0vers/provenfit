import { query } from "@/lib/db/client"
import { refreshMap } from "@/lib/knowledge/map"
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
  // Ranking every job is where every change to the facts ends, so the map is brought up to date here. A map
  // that fails to build keeps its last version, and ranking does not depend on it.
  if (!jobIds)
    await refreshMap().catch((error) => console.error("The profile map was not built:", error))
  const rows = await query<{
    id: string
    text: string
    likeness: number
    rejected_likeness: number | null
    rejected_title: string | null
    rejected_company: string | null
  }>(
    // The rejected postings are read once, not once per job, and each distance is worked out once: comparing
    // every job with every rejected one is most of the time a rerank takes.
    `with rejected as materialized (
       select rj.id, rj.embedding, rj.title, rj.company, lower(rj.company) as lower_company
       from feedback f join jobs rj on rj.id = f.subject_id
       where f.subject_kind = 'job' and f.verdict = 'unfit'
     )
     select j.id, j.title || E'\\n' || coalesce(j.posting->>'description', '') as text,
            coalesce((select avg(one) from (
              select 1 - (c.embedding <=> j.embedding) as one
              from chunks c where c.retired_at is null
              order by c.embedding <=> j.embedding limit $2) closest), 0)::float8 as likeness,
            1 - r.distance::float8 as rejected_likeness, r.title as rejected_title,
            r.company as rejected_company
     from jobs j
     left join lateral (
       -- One company's postings share its boilerplate whatever the role, so only other companies count.
       select distance, title, company from (
         select rj.embedding <=> j.embedding as distance, rj.title, rj.company
         from rejected rj
         where rj.id <> j.id and rj.lower_company <> lower(j.company)
         offset 0
       ) pairs
       order by distance limit 1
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
  // A job's row holds its embedding, so rewriting it rewrites the vector index too. One whose rank and note are
  // as they were is left alone, which after most changes is nearly every job.
  await query(
    `update jobs j set rank = v.rank, note = v.note
     from unnest($1::uuid[], $2::real[], $3::text[]) as v(id, rank, note)
     where j.id = v.id and (j.rank is distinct from v.rank or j.note is distinct from v.note)`,
    [ranked.map((one) => one.id), ranked.map((one) => one.rank), ranked.map((one) => one.note)],
  )
}

/**
 * Ranks again the jobs that saying "Not a fit" about this one, or taking it back, can move: those alike enough to
 * it to be ranked lower for it. Any other job's rank does not depend on this one, so the result is the same as
 * ranking every job, in a fraction of the time, which a button the user presses needs.
 */
export async function rankAround(jobId: string) {
  const near = await query<{ id: string }>(
    `select j.id from jobs j, jobs r
     where r.id = $1 and j.id <> r.id and 1 - (j.embedding <=> r.embedding) > $2`,
    [jobId, rejectedFloor],
  )
  await rankJobs(near.map((one) => one.id))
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
