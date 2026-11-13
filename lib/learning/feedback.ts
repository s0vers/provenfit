import { query } from "@/lib/db/client"

/**
 * Records that the user said a job is not a fit, with their reason if they gave one, and returns the feedback's
 * id. Saying it twice keeps one record, with the later reason.
 */
export async function rejectJob(jobId: string, reason: string | null) {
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

/** Takes back "Not a fit". A learning made from it stays, as the user approved or declined it on its own. */
export async function withdrawRejection(jobId: string) {
  await query(
    "delete from feedback where subject_kind = 'job' and subject_id = $1 and verdict = 'unfit'",
    [jobId],
  )
}

/**
 * Of the jobs Provenfit reviewed, the share the user did not reject, from 0 to 1. Null until something has been
 * reviewed. It should climb as learnings are approved.
 */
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
