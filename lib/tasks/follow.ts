import "server-only"

import { query } from "@/lib/db"
import { failOrphans, readTask, type TaskRow } from "@/lib/tasks"
import { isTerminal, pause, type TaskEvent } from "@/lib/task-state"
import type { LiveTaskView } from "@/lib/task-view"

const POLL_MS = 750
/** Proxies close a connection that stays silent too long; a ping line keeps it open. */
const PING_MS = 15_000
const TERMINAL_TYPES = ["done", "failed", "cancelled"]

/**
 * Streams a task's events after the given seq as NDJSON, polling every 750 ms, and closes after the terminal
 * event. The signal closes only this reader; the task runs on.
 */
export function taskEvents(id: string, after: number, signal: AbortSignal) {
  const encoder = new TextEncoder()
  const stop = new AbortController()
  const stopped = AbortSignal.any([signal, stop.signal])
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (line: object) =>
        controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`))
      let last = after
      let quietSince = Date.now()
      try {
        while (!stopped.aborted) {
          // Read before the events: a task ends in one transaction, so a row seen ended has its terminal event.
          const task = await readTask(id)
          const rows = await query<{
            seq: number
            type: string
            payload: object
            at: Date
          }>(
            "select seq, type, payload, at from task_events where task_id = $1 and seq > $2 order by seq",
            [id, last]
          )
          if (stopped.aborted) break
          for (const { seq, type, payload, at } of rows) {
            send({ ...payload, seq, type, at })
            last = seq
            if (isTerminal(type)) return controller.close()
          }
          if (!task) return controller.close()
          if (task.status !== "running") {
            // The reader already has the terminal event. Only a task whose events were pruned, 30 days after it
            // ended, has none stored; then the row still says how it ended.
            const [stored] = await query(
              "select 1 from task_events where task_id = $1 and type = any($2) limit 1",
              [id, TERMINAL_TYPES]
            )
            if (!stored) send(endingFromRow(task, last))
            return controller.close()
          }
          if (rows.length) quietSince = Date.now()
          else if (Date.now() - quietSince >= PING_MS) {
            send({ type: "ping" })
            quietSince = Date.now()
          }
          await pause(POLL_MS, stopped)
        }
        controller.close()
      } catch (error) {
        if (!stopped.aborted) controller.error(error)
      }
    },
    cancel() {
      stop.abort()
    },
  })
}

function endingFromRow(task: TaskRow, last: number): TaskEvent {
  const at = task.finishedAt ?? new Date()
  const seq = last + 1
  if (task.status === "done")
    return { seq, type: "done", at, result: task.result }
  if (task.status === "failed")
    return { seq, type: "failed", at, message: task.error, step: null }
  return {
    seq,
    type: "cancelled",
    at,
    by: task.error ? "deadline" : "user",
    ...(task.error ? { message: task.error } : {}),
  }
}

export type LiveTask = LiveTaskView & { createdAt: Date }

/**
 * Running tasks, oldest first, each with its latest stage and what its sidebar entry links to. Orphans fail first,
 * so a dead process's task is not listed.
 */
export async function liveTasks() {
  await failOrphans()
  return query<LiveTask>(
    `select t.id, t.kind, t.subject, s.payload->>'stage' as stage, s.payload->>'detail' as detail,
       t.created_at as "createdAt", coalesce(r.id, t.input->>'runId') as "runId", a.id as "applicationId"
     from tasks t
     left join lateral (
       select payload from task_events e where e.task_id = t.id and e.type = 'stage' order by seq desc limit 1
     ) s on true
     left join lateral (select id from runs where task_id = t.id limit 1) r on true
     left join lateral (
       select id from applications
       where t.subject like 'posting:%' and doc->'job'->>'id' = substr(t.subject, 9)
       order by created_at desc limit 1
     ) a on true
     where t.status = 'running'
     order by t.created_at`
  )
}
