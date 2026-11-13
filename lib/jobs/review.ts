import { query } from "@/lib/db/client"

import { review, type Review } from "./requirement"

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
