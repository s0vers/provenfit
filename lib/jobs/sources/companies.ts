import { query } from "@/lib/db/client"

import { systemApis, systems, type System } from "../boards/systems"
import { matchesTitle, titleWords, wordPattern } from "../titles"
import type { JobSource } from "./shared"

// A description is one request each, so a broad title is held to the newest postings.
const maxDescribed = 150
const requestsAtOnce = 8

type Row = {
  system: System
  slug: string
  job_id: string
  company: string
  title: string
  location: string
  remote: boolean
  url: string
  posted_at: string
  description: string | null
}

/** Listings whose title has every word of some title in it. SQL narrows by pattern; matchesTitle decides. */
async function listingsTitled(titles: string[]) {
  const patterns: string[] = []
  const clauses = titles
    .map(titleWords)
    .filter((words) => words.length)
    .map(
      (words) =>
        `(${words
          .map((word) => {
            patterns.push(wordPattern(word))
            return `p.title ~* ('\\m(' || $${patterns.length} || ')\\M')`
          })
          .join(" and ")})`,
    )
  if (!clauses.length) return []
  const rows = await query<Row>(
    `select p.system, p.slug, p.job_id, b.name as company, p.title, p.location, p.remote, p.url,
            p.posted_at, p.description
     from board_postings p join boards b using (system, slug)
     where ${clauses.join(" or ")}`,
    patterns,
  )
  return rows.filter((row) => matchesTitle(row.title, titles))
}

/** Fetches and stores the descriptions the listings lack, asking twice. One that cannot be read is left out. */
async function describe(rows: Row[]) {
  const describers = Object.fromEntries(
    systems.map((system) => [system, systemApis[system].describer()]),
  ) as Record<System, ReturnType<(typeof systemApis)[System]["describer"]>>
  const missing = rows.filter((row) => row.description === null)
  let next = 0
  const reader = async () => {
    while (next < missing.length) {
      const row = missing[next++]
      const read = () => describers[row.system](row.slug, row.job_id)
      try {
        // A board API that times out or answers 5xx under load usually answers the second ask.
        row.description = await read().catch(read)
        await query(
          "update board_postings set description = $4 where system = $1 and slug = $2 and job_id = $3",
          [row.system, row.slug, row.job_id, row.description],
        )
      } catch {
        // Left out of this search; the next one tries again.
      }
    }
  }
  await Promise.all(Array.from({ length: requestsAtOnce }, reader))
}

/** Postings on company boards whose titles match the search, read from the listings a refresh stored. */
export const companies: JobSource = {
  async search({ titles }) {
    const newest = (await listingsTitled(titles))
      .sort((a, b) => b.posted_at.localeCompare(a.posted_at))
      .slice(0, maxDescribed)
    await describe(newest)
    return newest
      .filter((row) => row.description !== null)
      .map((row) => ({
        source: "companies",
        externalId: `${row.system}:${row.slug}:${row.job_id}`,
        title: row.title,
        company: row.company,
        location: row.location || (row.remote ? "Remote" : ""),
        remote: row.remote,
        url: row.url,
        description: row.description!,
        tags: [systemApis[row.system].label, row.company],
        salary: "",
        postedAt: row.posted_at,
      }))
  },
}
