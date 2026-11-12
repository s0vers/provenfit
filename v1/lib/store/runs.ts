import "server-only"

import type { Run } from "@/lib/domain"
import { query } from "@/lib/db"
import { currentTask } from "@/lib/tasks/context"

export const runStore = {
  run: async (id: string) =>
    (await query<{ doc: Run }>("select doc from runs where id = $1", [id]))[0]
      ?.doc ?? null,
  /**
   * A run saved inside a task belongs to it. Once that task has ended, its late saves are refused, so work that
   * ignored a cancel cannot undo the status the task's end gave the run.
   */
  saveRun: (run: Run) =>
    query(
      `insert into runs (id, created_at, status, doc, task_id) values ($1, $2, $3, $4, $5)
       on conflict (id) do update set status = $3, doc = $4
       where $5::text is null or runs.task_id is distinct from $5
         or exists (select 1 from tasks where id = $5 and status = 'running')`,
      [run.id, run.createdAt, run.status, run, currentTask()?.id ?? null]
    ),
  /** The run a search task saved, once it has saved one. */
  runOfTask: async (taskId: string) =>
    (
      await query<{ doc: Run }>("select doc from runs where task_id = $1", [
        taskId,
      ])
    )[0]?.doc ?? null,
  runs: async () =>
    (
      await query<{ doc: Run }>(
        "select doc from runs order by created_at desc limit 50"
      )
    ).map((r) => r.doc),
  lastScheduledRun: async () =>
    (
      await query<{ doc: Run }>(
        "select doc from runs where doc->>'trigger' = 'scheduled' order by created_at desc limit 1"
      )
    )[0]?.doc ?? null,
  /** Finished scheduled runs that started after `since`, oldest first. */
  scheduledRunsSince: async (since: Date) =>
    (
      await query<{ doc: Run }>(
        "select doc from runs where doc->>'trigger' = 'scheduled' and status <> 'running' and created_at > $1 order by created_at",
        [since.toISOString()]
      )
    ).map((r) => r.doc),
  markOpened: (id: string) =>
    query(
      "update runs set doc = doc || jsonb_build_object('openedAt', now()) where id = $1 and doc->>'trigger' = 'scheduled' and doc->>'openedAt' is null",
      [id]
    ),
}
