import { untrusted } from "@/lib/ai/untrusted"
import { documentKinds, documentNames } from "@/lib/applications/document"
import { stageNames } from "@/lib/applications/stages"
import type { Stage } from "@/lib/applications/stages"
import { query } from "@/lib/db/client"

import { postingKeyFromLink } from "./boards/find"
import { samePage } from "./boards/site"
import { ownerOf } from "./group"
import { ageLimitDays, creditsOf, membersOf, shelfOf, sourceLabel, type Shelf } from "./list"
import { rankJobs } from "./matches"
import { review } from "./requirement"

type StoredJob = {
  id: string
  title: string
  company: string
  location: string
  url: string
  description: string
}

export const trimmedPosting =
  "This job was trimmed: it sat under Older or Closed for 90 days with nothing of yours on it, so its posting is no longer kept. Open the posting to read it."

export async function findJob(jobId: string): Promise<(StoredJob & { trimmed: boolean }) | null> {
  const owner = await ownerOf(jobId)
  if (!owner) return null
  const [job] = await query<StoredJob & { trimmed: boolean }>(
    `select id, title, company, coalesce(location, '') as location, url,
            coalesce(posting->>'description', '') as description, embedding is null as trimmed
     from jobs where id = $1`,
    [owner],
  )
  return job ?? null
}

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
  return row ? ownerOf(row.id) : null
}

export async function findPastedJob(externalId: string) {
  const [row] = await query<{ id: string }>(
    "select id from jobs where source = 'pasted' and external_id = $1",
    [externalId],
  )
  return row ? ownerOf(row.id) : null
}

export async function storedPosting(jobId: string) {
  const owner = await ownerOf(jobId)
  if (!owner) return null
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
    [owner],
  )
  if (!row) return null
  const { first_seen_at, searches, ...posting } = row
  return { ...posting, found: { at: first_seen_at.toISOString(), by: searches } }
}

export async function markAdded(jobId: string) {
  const owner = await ownerOf(jobId)
  if (owner) await query("update jobs set added_at = now() where id = $1", [owner])
}

export async function pinJob(jobId: string, pinned: boolean) {
  const owner = await ownerOf(jobId)
  if (!owner) return
  await query(
    "update jobs set pinned_at = case when $2 then coalesce(pinned_at, now()) end where id = $1",
    [owner, pinned],
  )
  if (pinned) await rankJobs([owner])
}

export async function jobById(jobId: string) {
  const owner = await ownerOf(jobId)
  if (!owner) return null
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
      trimmed: boolean
      shelf: Shelf
      source: string
      company_board: string | null
      system: string | null
      members: Parameters<typeof creditsOf>[0]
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
            j.embedding is null as trimmed, ${shelfOf("$2")} as shelf, j.source,
            b.name as company_board, b.system, ${membersOf("j")} as members
     from jobs j left join applications a on a.job_id = j.id
     left join boards b on j.source = 'companies'
       and b.system = split_part(j.external_id, ':', 1) and b.system <> 'site'
       and b.slug = split_part(j.external_id, ':', 2)
     where j.id = $1`,
    [owner, await ageLimitDays()],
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
    trimmed: row.trimmed,
    shelf: row.shelf,
    alsoOn: creditsOf(
      row.members,
      sourceLabel({ source: row.source, company, system: row.system, board: row.company_board }),
    ),
  }
}
export type JobDetail = NonNullable<Awaited<ReturnType<typeof jobById>>>

const postingChars = 2000

export async function jobNote(jobId: string) {
  const found = await jobById(jobId)
  if (!found) return null
  const { job, rank, note, review, written, stage, shelf, trimmed } = found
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
    ...(trimmed
      ? [`${trimmedPosting} Its title and company are all that is stored.`]
      : [`The posting, cut short:\n${posting.block}`, posting.rule]),
  ]
    .filter(Boolean)
    .join("\n")
}
