import { query } from "@/lib/db/client"

/**
 * Records that the user said a posting in a search is not a fit, with their reason if they gave one. Returns the
 * feedback's id, or null when the posting is not in that search. Saying it twice keeps one record, with the
 * later reason.
 */
export async function rejectMatch(searchId: string, jobId: string, reason: string | null) {
  const [match] = await query<{ id: string }>(
    "select id from matches where search_id = $1 and job_id = $2",
    [searchId, jobId],
  )
  if (!match) return null
  const [existing] = await query<{ id: string }>(
    `update feedback set reason = coalesce($2, reason), created_at = now()
     where subject_kind = 'match' and subject_id = $1 and verdict = 'unfit' returning id`,
    [match.id, reason],
  )
  if (existing) return existing.id
  const [created] = await query<{ id: string }>(
    `insert into feedback (subject_kind, subject_id, verdict, reason) values ('match', $1, 'unfit', $2)
     returning id`,
    [match.id, reason],
  )
  return created.id
}

/**
 * Of the jobs Provenfit reviewed, the share the user did not reject, from 0 to 1. Null until something has been
 * reviewed. It should climb as learnings are approved.
 */
export async function keptRate(): Promise<number | null> {
  const [row] = await query<{ reviewed: number; rejected: number }>(
    `select count(*)::int as reviewed,
            count(*) filter (where exists (
              select 1 from feedback f join matches m on m.id = f.subject_id
              where f.subject_kind = 'match' and m.job_id = j.id and f.verdict = 'unfit'))::int as rejected
     from jobs j where j.review is not null`,
  )
  return row.reviewed ? (row.reviewed - row.rejected) / row.reviewed : null
}
