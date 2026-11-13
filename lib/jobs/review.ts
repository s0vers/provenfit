import { query } from "@/lib/db/client"

import { review, type Review } from "./requirement"

type StoredJob = {
  id: string
  title: string
  company: string
  location: string
  url: string
  description: string
}

export async function findJob(jobId: string): Promise<StoredJob | null> {
  const [job] = await query<StoredJob>(
    `select id, title, company, coalesce(location, '') as location, url,
            coalesce(posting->>'description', '') as description
     from jobs where id = $1`,
    [jobId],
  )
  return job ?? null
}

/** Stores a job's review, replacing the one it had. */
export async function saveReview(jobId: string, found: Review) {
  await query(
    "update jobs set review = $2, reviewed_at = now(), review_stale = false where id = $1",
    [jobId, JSON.stringify(found)],
  )
}

/** The stored review of a job, or null when it has not been reviewed. */
export async function findReview(jobId: string): Promise<Review | null> {
  const [row] = await query<{ review: unknown }>("select review from jobs where id = $1", [jobId])
  return row?.review ? review.parse(row.review) : null
}

/**
 * The stored review of a job when it is still good: written since the facts it rests on last changed. A review
 * is paid for, so one that is current is shown again instead of being run again.
 */
export async function currentReview(jobId: string): Promise<Review | null> {
  const [row] = await query<{ review: unknown }>(
    "select review from jobs where id = $1 and not review_stale",
    [jobId],
  )
  return row?.review ? review.parse(row.review) : null
}

/**
 * Everything known about one job in one search, for the page that shows it: the posting, its review, where
 * its application stands and what has been written for it. Null when the job is not in that search.
 */
export async function matchDetail(searchName: string, jobId: string) {
  const [row] = await query<{
    review: unknown
    stale: boolean
    note: string | null
    stage: string | null
    resume: boolean
    cv: boolean
    cover_letter: boolean
    has_prep: boolean
  }>(
    `select j.review, j.review_stale as stale, j.note, a.stage,
            a.resume is not null as resume, a.cv is not null as cv,
            a.cover_letter is not null as cover_letter, a.interview_prep is not null as has_prep
     from matches m
     join jobs j on j.id = m.job_id
     join searches s on s.id = m.search_id
     left join applications a on a.job_id = m.job_id
     where lower(s.name) = lower($1) and m.job_id = $2`,
    [searchName, jobId],
  )
  const job = row && (await findJob(jobId))
  if (!row || !job) return null
  return {
    job,
    review: row.review ? review.parse(row.review) : null,
    stale: row.stale,
    note: row.note,
    stage: row.stage,
    written: (["resume", "cv", "cover_letter"] as const).filter((kind) => row[kind]),
    hasPrep: row.has_prep,
  }
}
