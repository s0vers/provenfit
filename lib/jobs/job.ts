import { untrusted } from "@/lib/ai/untrusted"
import { documentKinds, documentNames } from "@/lib/applications/document"
import { stageNames } from "@/lib/applications/stages"
import type { Stage } from "@/lib/applications/stages"
import { query } from "@/lib/db/client"

import { postingKeyFromLink } from "./boards/find"
import { samePage } from "./boards/site"
import { ageLimitDays, shelfOf, type Shelf } from "./list"
import { review } from "./requirement"

type StoredJob = {
  id: string
  title: string
  company: string
  location: string
  url: string
  description: string
}

/** A stored job's posting, enough to review it or write for it. Null when there is no job with that id. */
export async function findJob(jobId: string): Promise<StoredJob | null> {
  const [job] = await query<StoredJob>(
    `select id, title, company, coalesce(location, '') as location, url,
            coalesce(posting->>'description', '') as description
     from jobs where id = $1`,
    [jobId],
  )
  return job ?? null
}

/**
 * The stored job a link is to, before any page is read, or null. A link is looked for as given and without what
 * only says where the visitor came from, and a hosted board's posting link also by the key its board stores it
 * under, so a job a search found is known when the user pastes it.
 */
export async function findJobByLink(link: string) {
  let plain: string | null = null
  try {
    plain = samePage(new URL(link.trim()))
  } catch {
    return null
  }
  const links = [...new Set([link.trim(), plain])]
  const [row] = await query<{ id: string }>(
    `select id from jobs
     where (source = 'pasted' and external_id = any($1)) or url = any($1)
        or (source = 'companies' and external_id = $2)
     order by first_seen_at limit 1`,
    [links, postingKeyFromLink(link)],
  )
  return row?.id ?? null
}

/** The stored job a pasted posting is, by the same key the first paste stored it under, or null. */
export async function findPastedJob(externalId: string) {
  const [row] = await query<{ id: string }>(
    "select id from jobs where source = 'pasted' and external_id = $1",
    [externalId],
  )
  return row?.id ?? null
}

/** What a job already stored states, and when and by what it was found, for a link or a posting added again. */
export async function storedPosting(jobId: string) {
  const [row] = await query<{
    title: string
    company: string
    location: string
    remote: boolean
    salary: string
    url: string
    closed: boolean
    first_seen_at: Date
    searches: string[]
  }>(
    `select j.title, j.company, coalesce(j.location, '') as location,
            coalesce((j.posting->>'remote')::boolean, false) as remote,
            coalesce(j.posting->>'salary', '') as salary, j.url, j.closed_at is not null as closed,
            j.first_seen_at,
            coalesce((select array_agg(s.name order by m.created_at) from matches m
                      join searches s on s.id = m.search_id where m.job_id = j.id), '{}') as searches
     from jobs j where j.id = $1`,
    [jobId],
  )
  if (!row) return null
  const { first_seen_at, searches, ...posting } = row
  return { ...posting, found: { at: first_seen_at.toISOString(), by: searches } }
}

/** Pins a job or unpins it. A pinned job stays listed however old it gets. */
export async function pinJob(jobId: string, pinned: boolean) {
  await query(
    "update jobs set pinned_at = case when $2 then coalesce(pinned_at, now()) end where id = $1",
    [jobId, pinned],
  )
}

/**
 * Everything known about one job, for every place that shows it whole: its page, its row opened in place, and
 * its chat. Null when there is no job with that id.
 */
export async function jobById(jobId: string) {
  const [row] = await query<
    StoredJob & {
      rank: number
      note: string | null
      review: unknown
      review_stale: boolean
      searches: string[]
      stage: Stage | null
      resume: boolean
      cv: boolean
      cover_letter: boolean
      has_prep: boolean
      application_stale: boolean
      pinned: boolean
      closed: boolean
      shelf: Shelf
    }
  >(
    `select j.id, j.title, j.company, coalesce(j.location, '') as location, j.url,
            coalesce(j.posting->>'description', '') as description,
            j.rank::float8 as rank, j.note, j.review, j.review_stale,
            coalesce((select array_agg(s.name order by m.created_at) from matches m
                      join searches s on s.id = m.search_id where m.job_id = j.id), '{}') as searches,
            a.stage, coalesce(a.resume is not null, false) as resume, coalesce(a.cv is not null, false) as cv,
            coalesce(a.cover_letter is not null, false) as cover_letter,
            coalesce(a.interview_prep is not null, false) as has_prep,
            coalesce(a.stale, false) as application_stale,
            j.pinned_at is not null as pinned, j.closed_at is not null as closed,
            ${shelfOf("$2")} as shelf
     from jobs j left join applications a on a.job_id = j.id
     where j.id = $1`,
    [jobId, await ageLimitDays()],
  )
  if (!row) return null
  const { id, title, company, location, url, description } = row
  return {
    job: { id, title, company, location, url, description },
    searches: row.searches,
    rank: row.rank,
    note: row.note,
    review: row.review ? review.parse(row.review) : null,
    reviewStale: row.review_stale,
    stage: row.stage,
    written: documentKinds.filter((kind) => row[kind]),
    hasPrep: row.has_prep,
    applicationStale: row.application_stale,
    pinned: row.pinned,
    closed: row.closed,
    shelf: row.shelf,
  }
}
export type JobDetail = NonNullable<Awaited<ReturnType<typeof jobById>>>

// Enough of the posting for the model to answer questions about it; the review holds what it requires.
const postingChars = 2000

/**
 * What the model is told about the job a chat is about, beside the facts, so "write my resume" or "why is this
 * ranked low" needs no question back. It names the job's id, which the model passes to a job skill as it would
 * any id. The posting is someone else's text, so it goes inside its own tags with the rule for them beside it.
 */
export async function jobNote(jobId: string) {
  const found = await jobById(jobId)
  if (!found) return null
  const { job, rank, note, review, written, stage, shelf } = found
  const requirements = (status: string) =>
    review?.requirements.filter((one) => one.status === status).map((one) => one.text) ?? []
  const posting = untrusted("job_posting", job.description.slice(0, postingChars))
  return [
    "This chat is about the job below. Use its id when the user means this job.",
    `Job id: ${job.id}`,
    `${job.title} at ${job.company || "a company the posting does not name"}${job.location ? `, ${job.location}` : ""}`,
    `Rank: ${Math.round(rank * 100)} of 100${note ? `. ${note}` : ""}`,
    review
      ? [
          `Review: ${review.summary}`,
          `Proven: ${requirements("proven").join("; ") || "nothing"}`,
          `Open: ${requirements("open").join("; ") || "nothing"}`,
          `Missing: ${requirements("missing").join("; ") || "nothing"}`,
        ].join("\n")
      : "Not reviewed yet.",
    `Written: ${written.map((kind) => documentNames[kind]).join(", ") || "nothing yet"}`,
    `Stage: ${stage ? stageNames[stage] : "none"}`,
    shelf === "unfit"
      ? "The user marked this job Not a fit without saying why. If they give a reason, record it with learn_from_feedback."
      : "",
    `The posting, cut short:\n${posting.block}`,
    posting.rule,
  ]
    .filter(Boolean)
    .join("\n")
}
