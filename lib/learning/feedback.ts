import { query } from "@/lib/db/client"
import { ownerOf } from "@/lib/jobs/group"

export async function rejectJob(given: string, reason: string | null) {
  const jobId = await ownerOf(given)
  const [existing] = await query<{ id: string }>(
    `update feedback set reason = coalesce($2, reason), created_at = now()
     where subject_kind = 'job' and subject_id = $1 and verdict = 'unfit' returning id`,
    [jobId, reason],
  )
  if (existing) return existing.id
  const [created] = await query<{ id: string }>(
    `insert into feedback (subject_kind, subject_id, verdict, reason) values ('job', $1, 'unfit', $2)
     returning id`,
    [jobId, reason],
  )
  return created.id
}

export async function withdrawRejection(given: string) {
  const jobId = await ownerOf(given)
  await query(
    "delete from feedback where subject_kind = 'job' and subject_id = $1 and verdict = 'unfit'",
    [jobId],
  )
}

export async function keptRate(): Promise<number | null> {
  const [row] = await query<{ reviewed: number; rejected: number }>(
    `select count(*)::int as reviewed,
            count(*) filter (where exists (
              select 1 from feedback f
              where f.subject_kind = 'job' and f.subject_id = j.id and f.verdict = 'unfit'))::int as rejected
     from jobs j where j.review is not null`,
  )
  return row.reviewed ? (row.reviewed - row.rejected) / row.reviewed : null
}
