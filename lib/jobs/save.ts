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

/**
 * Stores postings, skipping ones already seen. A posting seen again only has its last-seen time moved, so the
 * model that embeds new postings runs once per posting.
 */
export async function savePostings(postings: Posting[]) {
  const distinct = [
    ...new Map(postings.map((found) => [`${found.source}\n${found.externalId}`, found])).values(),
  ]
  if (!distinct.length) return { saved: 0, alreadySeen: 0 }

  const seen = await query<{ source: string; external_id: string }>(
    `update jobs set last_seen_at = now()
     where (source, external_id) in (select * from unnest($1::text[], $2::text[]))
     returning source, external_id`,
    [distinct.map((found) => found.source), distinct.map((found) => found.externalId)],
  )
  const seenKeys = new Set(seen.map((row) => `${row.source}\n${row.external_id}`))
  const fresh = distinct.filter((found) => !seenKeys.has(`${found.source}\n${found.externalId}`))

  const vectors = await embed(fresh.map(textToEmbed), "document")
  for (const [index, found] of fresh.entries()) {
    const { source, externalId, url, title, company, location } = found
    await query(
      `insert into jobs (source, external_id, url, title, company, location, posting, embedding)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (source, external_id) do update set last_seen_at = now()`,
      [
        source,
        externalId,
        url,
        title,
        company,
        location,
        JSON.stringify(found),
        JSON.stringify(vectors[index]),
      ],
    )
  }
  return { saved: fresh.length, alreadySeen: seenKeys.size }
}
