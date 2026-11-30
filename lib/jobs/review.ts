import { query } from "@/lib/db/client"

import { ownerOf } from "./group"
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
    `select id from jobs where review_stale and review is not null
     order by rank desc, id limit $1`,
    [limit],
  )
  return rows.map(({ id }) => id)
}

export async function countStaleReviews(): Promise<number> {
  const [{ count }] = await query<{ count: number }>(
    "select count(*)::int as count from jobs where review_stale and review is not null",
  )
  return count
}
