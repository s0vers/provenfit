import { query } from "@/lib/db/client"
import { activeLearnings } from "@/lib/learning/learnings"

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

/** Puts postings into a search as matches. One already there is left as it is. */
export async function addMatches(searchId: string, jobIds: string[]) {
  if (!jobIds.length) return
  await query(
    `insert into matches (search_id, job_id, rank)
     select $1, * , 0 from unnest($2::uuid[]) on conflict (search_id, job_id) do nothing`,
    [searchId, jobIds],
  )
}

/**
 * Ranks every match of a search. The base is how close the posting is to the user's facts: its mean likeness to
 * the closest few. That is then moved by what the user has said: down when the posting is much like one they
 * rejected at another company, and down or up when it mentions a term of a learning they approved. Each move
 * is written to the match as a note, so the list can say why. It asks no model, so it runs after every change.
 */
export async function rankMatches(searchId: string) {
  const rows = await query<{
    id: string
    text: string
    likeness: number
    rejected_likeness: number | null
    rejected_title: string | null
    rejected_company: string | null
  }>(
    `select m.id, j.title || E'\\n' || coalesce(j.posting->>'description', '') as text,
            coalesce((select avg(one) from (
              select 1 - (c.embedding <=> j.embedding) as one
              from chunks c where c.retired_at is null
              order by c.embedding <=> j.embedding limit $2) closest), 0)::float8 as likeness,
            r.likeness::float8 as rejected_likeness, r.title as rejected_title, r.company as rejected_company
     from matches m
     join jobs j on j.id = m.job_id
     left join lateral (
       -- One company's postings share its boilerplate whatever the role, so only other companies count.
       select 1 - (rj.embedding <=> j.embedding) as likeness, rj.title, rj.company
       from feedback f
       join matches rm on rm.id = f.subject_id
       join jobs rj on rj.id = rm.job_id
       where f.subject_kind = 'match' and f.verdict = 'unfit'
         and rj.id <> j.id and lower(rj.company) <> lower(j.company)
       order by rj.embedding <=> j.embedding limit 1
     ) r on true
     where m.search_id = $1`,
    [searchId, factsCompared],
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
    `update matches m set rank = v.rank, note = v.note
     from unnest($1::uuid[], $2::real[], $3::text[]) as v(id, rank, note) where m.id = v.id`,
    [ranked.map((one) => one.id), ranked.map((one) => one.rank), ranked.map((one) => one.note)],
  )
}

export async function rankAllSearches() {
  const searches = await query<{ id: string }>("select id from searches")
  for (const search of searches) await rankMatches(search.id)
}

/** A search's best matches, closest first. A posting the user rejected is not among them. */
export async function topMatches(searchId: string, limit: number): Promise<Match[]> {
  const rows = await query<Omit<Match, "jobId"> & { job_id: string }>(
    `select j.id as job_id, j.title, j.company, coalesce(j.location, '') as location, j.url, j.source,
            m.rank::float8 as rank, m.note,
            (select array_agg(one->>'status' order by position)
               from jsonb_array_elements(m.review->'requirements') with ordinality as each(one, position)) as proof
     from matches m join jobs j on j.id = m.job_id
     where m.search_id = $1 and j.closed_at is null
       and not exists (select 1 from feedback f
                       where f.subject_kind = 'match' and f.subject_id = m.id and f.verdict = 'unfit')
     order by m.rank desc, j.first_seen_at desc, j.id
     limit $2`,
    [searchId, limit],
  )
  return rows.map(({ job_id, ...match }) => ({ jobId: job_id, ...match }))
}
