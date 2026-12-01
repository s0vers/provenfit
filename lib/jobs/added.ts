import { query } from "@/lib/db/client"

import { jobRow, type JobListRow } from "./list"

const shownAtOnce = 5

export async function addedJobs(from: number): Promise<{ rows: JobListRow[]; more: boolean }> {
  const ids = await query<{ id: string }>(
    `select id from jobs where added_at is not null order by added_at desc, id
     limit $1 offset $2`,
    [shownAtOnce + 1, from],
  )
  const rows = await Promise.all(ids.slice(0, shownAtOnce).map(({ id }) => jobRow(id)))
  return { rows: rows.filter((row) => row !== null), more: ids.length > shownAtOnce }
}
