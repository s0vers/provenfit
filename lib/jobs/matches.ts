import { query } from "@/lib/db/client"
import { refreshMap, skillCover } from "@/lib/knowledge/map"
import { activeLearnings } from "@/lib/learning/learnings"
import { setSetting } from "@/lib/settings"

import { isOwner, ownerOf, ownersOf } from "./group"
import { ageLimitDays, shelfOf } from "./list"

import type { Status } from "./requirement"
import { finder, prepare } from "./terms"

type Match = {
  jobId: string
  title: string
  company: string
  location: string
  url: string
  source: string
  rank: number
  note: string | null
  proof: Status[] | null
}

const factsCompared = 3
const coverWeight = 1 / 3

const rejectedFloor = 0.8
const rejectedFull = 0.95
const rejectedStrength = 0.5
const avoided = 0.6
const preferred = 1.2

export async function addMatches(searchId: string, jobIds: string[]) {
  if (!jobIds.length) return
  await query(
    `insert into matches (search_id, job_id)
     select $1, * from unnest($2::uuid[]) on conflict (search_id, job_id) do nothing`,
    [searchId, [...new Set((await ownersOf(jobIds)).values())]],
  )
}

export async function jobsFoundBy(searchId: string) {
  const rows = await query<{ job_id: string }>("select job_id from matches where search_id = $1", [
    searchId,
  ])
  return rows.map((row) => row.job_id)
}

export async function rankJobs(jobIds?: string[]) {
  await refreshMap()
  const rows = await query<{
    id: string
    text: string
    likeness: number
    rejected_likeness: number | null
    rejected_title: string | null
    rejected_company: string | null
  }>(
    `with rejected as materialized (
       select rj.id, rj.embedding, rj.title, rj.company, lower(rj.company) as lower_company
       from feedback f join jobs rj on rj.id = f.subject_id
       where f.subject_kind = 'job' and f.verdict = 'unfit' and rj.embedding is not null
     )
     select j.id, j.title || E'\\n' || coalesce(j.posting->>'description', '') as text,
            coalesce((select avg(one) from (
              select 1 - (c.embedding <=> j.embedding) as one
              from chunks c where c.retired_at is null
              order by c.embedding <=> j.embedding limit $2) closest), 0)::float8 as likeness,
            1 - r.distance::float8 as rejected_likeness, r.title as rejected_title,
            r.company as rejected_company
     from jobs j
     left join applications a on a.job_id = j.id
     left join lateral (
       select distance, title, company from (
         select rj.embedding <=> j.embedding as distance, rj.title, rj.company
         from rejected rj
         where rj.id <> j.id and rj.lower_company <> lower(j.company)
         offset 0
       ) pairs
       order by distance limit 1
     ) r on true
     where j.embedding is not null and ${shelfOf("$3")} = 'listed' and ${isOwner("j")}
       and ($1::uuid[] is null or j.id = any($1))`,
    [jobIds ?? null, factsCompared, await ageLimitDays()],
  )
  if (!rows.length) return
  const [learnings, cover] = await Promise.all([activeLearnings(), skillCover()])
  const learned = learnings.map((learning) => ({
    ...learning,
    finders: learning.terms.map((term) => ({ term, found: finder(term) })),
  }))

  const ranked = rows.map((row) => {
    const text = prepare(row.text)
    let rank = row.likeness * (1 - coverWeight + coverWeight * cover(text))
    let note: string | null = null
    const pull = Math.min(
      Math.max(((row.rejected_likeness ?? 0) - rejectedFloor) / (rejectedFull - rejectedFloor), 0),
      1,
    )
    if (pull > 0) {
      rank *= 1 - rejectedStrength * pull
      note = `Much like ${row.rejected_title} at ${row.rejected_company}, which you said was not a fit`
    }
    for (const learning of learned) {
      const term = learning.finders.find(({ found }) => found(text))?.term
      if (!term) continue
      rank *= learning.direction === "avoid" ? avoided : preferred
      note = `Mentions "${term}": ${learning.statement}`
    }
    return { id: row.id, rank: Math.min(rank, 1), note }
  })
  await query(
    `update jobs j set rank = v.rank, note = v.note
     from unnest($1::uuid[], $2::real[], $3::text[]) as v(id, rank, note)
     where j.id = v.id and (j.rank is distinct from v.rank or j.note is distinct from v.note)`,
    [ranked.map((one) => one.id), ranked.map((one) => one.rank), ranked.map((one) => one.note)],
  )
}

export async function changeAgeLimit(days: number) {
  await setSetting("jobAgeLimitDays", days)
  await rankJobs()
}

export async function rankAround(jobId: string) {
  const near = await query<{ id: string }>(
    `select j.id from jobs j, jobs r
     where r.id = $1 and j.id <> r.id and 1 - (j.embedding <=> r.embedding) > $2
       and ${isOwner("j")}`,
    [await ownerOf(jobId), rejectedFloor],
  )
  await rankJobs(near.map((one) => one.id))
}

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
