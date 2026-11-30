import { query } from "@/lib/db/client"
import { checkFeedPages } from "@/lib/jobs/feed-pages"
import { trimJobs } from "@/lib/jobs/trim"

export async function runPageCheckIfDue() {
  const [task] = await query<{ id: string }>(
    `insert into tasks (kind, state, started_at)
     select 'page_check', 'running', now()
     where not exists (select 1 from tasks
                       where kind = 'page_check' and created_at > now() - interval '24 hours')
     returning id`,
  )
  if (!task) return null
  try {
    const summary = { ...(await checkFeedPages()), trimmed: await trimJobs() }
    await query("update tasks set state = 'done', finished_at = now() where id = $1", [task.id])
    return summary
  } catch (error) {
    await query(
      "update tasks set state = 'failed', finished_at = now(), error = $2 where id = $1",
      [task.id, error instanceof Error ? error.message : String(error)],
    )
    throw error
  }
}
