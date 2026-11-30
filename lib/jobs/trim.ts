import { query } from "@/lib/db/client"

import { ageLimitDays } from "./list"

const trimAfterDays = 90

export async function trimJobs() {
  const rows = await query<{ id: string }>(
    `update jobs j set posting = j.posting - 'description', embedding = null
     where j.embedding is not null and j.pinned_at is null
       and least(j.closed_at, j.first_seen_at + make_interval(days => $1))
           < now() - make_interval(days => $2)
       and not exists (select 1 from applications a where a.job_id = j.id)
       and not exists (select 1 from threads t where t.kind = 'job' and t.subject_id = j.id)
       and not exists (select 1 from feedback f
                       where f.subject_kind = 'job' and f.subject_id = j.id and f.verdict = 'unfit')
     returning j.id`,
    [await ageLimitDays(), trimAfterDays],
  )
  return rows.length
}
