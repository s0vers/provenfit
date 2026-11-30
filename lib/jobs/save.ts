import { query } from "@/lib/db/client"
import { embed } from "@/lib/knowledge/embed"

import { groupJobs, ownersOf, settleGroupsOf } from "./group"
import { rankJobs } from "./matches"
import type { Posting } from "./posting"

const embeddedChars = 2000

const textToEmbed = (posting: Posting) =>
  `${posting.title} at ${posting.company}. ${posting.tags.join(", ")}.\n${posting.description}`.slice(
    0,
    embeddedChars,
  )

const statedDate = (postedAt: string) => {
  const date = new Date(postedAt)
  return /^\d{4}-\d{2}-\d{2}/.test(postedAt) && !Number.isNaN(date.getTime())
    ? date.toISOString()
    : null
}

export async function settleChanged(jobIds: string[]) {
  const owners = await settleGroupsOf(jobIds)
  if (owners.length) await rankJobs(owners)
}

const keyOf = (posting: { source: string; externalId: string }) =>
  `${posting.source}\n${posting.externalId}`

export async function savePostings(postings: Posting[]) {
  const distinct = [...new Map(postings.map((found) => [keyOf(found), found])).values()]
  if (!distinct.length) return { saved: 0, alreadySeen: 0, jobIds: [] }

  const seen = await query<{ id: string; source: string; external_id: string; reopened: boolean }>(
    `with before as (
       select id, closed_at from jobs
       where (source, external_id) in (select * from unnest($1::text[], $2::text[]))
       for update
     )
     update jobs set last_seen_at = now(), closed_at = null from before
     where jobs.id = before.id
     returning jobs.id, jobs.source, jobs.external_id, before.closed_at is not null as reopened`,
    [distinct.map((found) => found.source), distinct.map((found) => found.externalId)],
  )
  const seenKeys = new Set(
    seen.map((row) => keyOf({ source: row.source, externalId: row.external_id })),
  )
  const fresh = distinct.filter((found) => !seenKeys.has(keyOf(found)))

  const vectors = await embed(fresh.map(textToEmbed), "document")
  const stored = seen.map((row) => row.id)
  for (const [index, found] of fresh.entries()) {
    const { source, externalId, url, title, company, location } = found
    const [row] = await query<{ id: string }>(
      `insert into jobs (source, external_id, url, title, company, location, posting, embedding, posted_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, least(coalesce($9::timestamptz, now()), now()))
       on conflict (source, external_id) do update set last_seen_at = now()
       returning id`,
      [
        source,
        externalId,
        url,
        title,
        company,
        location,
        JSON.stringify(found),
        JSON.stringify(vectors[index]),
        statedDate(found.postedAt),
      ],
    )
    stored.push(row.id)
  }
  await groupJobs()
  await settleChanged(seen.filter((row) => row.reopened).map((row) => row.id))
  const owners = await ownersOf(stored)
  const roles = stored.slice(seen.length).filter((id) => owners.get(id) === id).length
  return {
    saved: roles,
    alreadySeen: distinct.length - roles,
    jobIds: [...new Set(stored.map((id) => owners.get(id) ?? id))],
  }
}

export async function markClosed(jobId: string) {
  await query("update jobs set closed_at = coalesce(closed_at, now()) where id = $1", [jobId])
  await settleChanged([jobId])
}

export async function closeUnlisted(source: string, listed: string[]) {
  if (!listed.length) return
  const changed = await query<{ id: string }>(
    `update jobs set closed_at = case when external_id = any($2) then null else now() end
     where source = $1 and (closed_at is null) = not (external_id = any($2))
     returning id`,
    [source, listed],
  )
  await settleChanged(changed.map((row) => row.id))
}
