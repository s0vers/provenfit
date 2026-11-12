import { query } from "@/lib/db/client"

import type { Status } from "./requirement"

export type Match = {
  jobId: string
  title: string
  company: string
  location: string
  url: string
  source: string
  /** How close the posting is to the user's facts, from 0 to 1. Zero when there are no facts yet. */
  rank: number
  /** One status per requirement once the posting has been reviewed, else null. */
  proof: Status[] | null
}

// One strong role should outweigh a thin likeness spread across many facts, so only the closest few count.
const factsCompared = 3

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
 * Ranks every match of a search by how close its posting is to the user's facts: the mean likeness of the
 * posting to its closest few facts. It asks no model, so it costs nothing and can run after every change.
 */
export async function rankMatches(searchId: string) {
  await query(
    `update matches m set rank = coalesce(
       (select avg(likeness) from (
          select 1 - (c.embedding <=> j.embedding) as likeness
          from chunks c where c.retired_at is null
          order by c.embedding <=> j.embedding limit $2
        ) closest), 0), stale = false
     from jobs j where j.id = m.job_id and m.search_id = $1`,
    [searchId, factsCompared],
  )
}

/** A search's best matches, closest first. */
export async function topMatches(searchId: string, limit: number): Promise<Match[]> {
  const rows = await query<Omit<Match, "jobId"> & { job_id: string }>(
    `select j.id as job_id, j.title, j.company, coalesce(j.location, '') as location, j.url, j.source,
            m.rank::float8 as rank,
            (select array_agg(one->>'status' order by position)
               from jsonb_array_elements(m.review->'requirements') with ordinality as each(one, position)) as proof
     from matches m join jobs j on j.id = m.job_id
     where m.search_id = $1 and j.closed_at is null
     order by m.rank desc, j.first_seen_at desc, j.id
     limit $2`,
    [searchId, limit],
  )
  return rows.map(({ job_id, ...match }) => ({ jobId: job_id, ...match }))
}
