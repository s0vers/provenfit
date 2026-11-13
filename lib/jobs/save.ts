import { query } from "@/lib/db/client"
import { embed } from "@/lib/knowledge/embed"

import type { Posting } from "./posting"

// The start of a posting says what the job is; the rest is mostly benefits and boilerplate that every
// posting from one company shares.
const embeddedChars = 2000

const textToEmbed = (posting: Posting) =>
  `${posting.title} at ${posting.company}. ${posting.tags.join(", ")}.\n${posting.description}`.slice(
    0,
    embeddedChars,
  )

/** The date a posting states, when it states one that reads as a time. A board's own text is not trusted. */
const statedDate = (postedAt: string) => {
  const date = new Date(postedAt)
  return /^\d{4}-\d{2}-\d{2}/.test(postedAt) && !Number.isNaN(date.getTime())
    ? date.toISOString()
    : null
}

const keyOf = (posting: { source: string; externalId: string }) =>
  `${posting.source}\n${posting.externalId}`

/**
 * Stores postings, skipping ones already seen. A posting seen again only has its last-seen time moved, so the
 * model that embeds new postings runs once per posting. `jobIds` names every posting given, new or not.
 */
export async function savePostings(postings: Posting[]) {
  const distinct = [...new Map(postings.map((found) => [keyOf(found), found])).values()]
  if (!distinct.length) return { saved: 0, alreadySeen: 0, jobIds: [] }

  const seen = await query<{ id: string; source: string; external_id: string }>(
    // A job seen again is open again, whatever closed it before.
    `update jobs set last_seen_at = now(), closed_at = null
     where (source, external_id) in (select * from unnest($1::text[], $2::text[]))
     returning id, source, external_id`,
    [distinct.map((found) => found.source), distinct.map((found) => found.externalId)],
  )
  const seenKeys = new Set(
    seen.map((row) => keyOf({ source: row.source, externalId: row.external_id })),
  )
  const fresh = distinct.filter((found) => !seenKeys.has(keyOf(found)))

  const vectors = await embed(fresh.map(textToEmbed), "document")
  const jobIds = seen.map((row) => row.id)
  for (const [index, found] of fresh.entries()) {
    const { source, externalId, url, title, company, location } = found
    const [row] = await query<{ id: string }>(
      // A date not yet come is the day the job was first seen, so the age and the date sort never run ahead.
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
    jobIds.push(row.id)
  }
  return { saved: fresh.length, alreadySeen: seenKeys.size, jobIds }
}

/** Marks a job closed, as when its own page says it is no longer open. */
export async function markClosed(jobId: string) {
  await query("update jobs set closed_at = coalesce(closed_at, now()) where id = $1", [jobId])
}
