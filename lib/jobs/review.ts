import { query } from "@/lib/db/client"

import type { Review } from "./requirement"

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
