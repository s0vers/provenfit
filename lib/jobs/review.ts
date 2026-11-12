import { query } from "@/lib/db/client"

import { review, type Review } from "./requirement"

export type StoredJob = {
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

/** Stores a review on the match it belongs to. Returns false when the posting is not in that search. */
export async function saveReview(searchId: string, jobId: string, found: Review) {
  const rows = await query(
    `update matches set review = $3, reviewed_at = now(), stale = false
     where search_id = $1 and job_id = $2 returning id`,
    [searchId, jobId, JSON.stringify(found)],
  )
  return rows.length > 0
}

/** The stored review of a posting in a search, or null when it has not been reviewed. */
export async function findReview(searchId: string, jobId: string): Promise<Review | null> {
  const [row] = await query<{ review: unknown }>(
    "select review from matches where search_id = $1 and job_id = $2",
    [searchId, jobId],
  )
  return row?.review ? review.parse(row.review) : null
}

/**
 * The stored review of a posting when it is still good: written since the facts it rests on last changed. A
 * review is paid for, so one that is current is shown again instead of being run again.
 */
export async function currentReview(searchId: string, jobId: string): Promise<Review | null> {
  const [row] = await query<{ review: unknown }>(
    "select review from matches where search_id = $1 and job_id = $2 and not stale",
    [searchId, jobId],
  )
  return row?.review ? review.parse(row.review) : null
}
