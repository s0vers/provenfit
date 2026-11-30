import { query } from "@/lib/db/client"

import { ownerOf } from "./group"
import { ageLimitDays, shelfOf } from "./list"
import { review, type Review } from "./requirement"

export async function saveReview(jobId: string, found: Review) {
  await query(
    "update jobs set review = $2, reviewed_at = now(), review_stale = false where id = $1",
    [await ownerOf(jobId), JSON.stringify(found)],
  )
}

export async function findReview(jobId: string): Promise<Review | null> {
  const [row] = await query<{ review: unknown }>("select review from jobs where id = $1", [
    await ownerOf(jobId),
  ])
  return row?.review ? review.parse(row.review) : null
}

export async function currentReview(jobId: string): Promise<Review | null> {
  const [row] = await query<{ review: unknown }>(
    "select review from jobs where id = $1 and not review_stale",
    [await ownerOf(jobId)],
  )
  return row?.review ? review.parse(row.review) : null
}

export async function staleReviews(limit: number): Promise<string[]> {
  const rows = await query<{ id: string }>(
    `select j.id from jobs j left join applications a on a.job_id = j.id
     where j.review_stale and j.review is not null and ${shelfOf("$2")} = 'listed'
     order by j.rank desc, j.id limit $1`,
    [limit, await ageLimitDays()],
  )
  return rows.map(({ id }) => id)
}

export async function countStaleReviews(): Promise<number> {
  const [{ count }] = await query<{ count: number }>(
    "select count(*)::int as count from jobs where review_stale and review is not null",
  )
  return count
}
