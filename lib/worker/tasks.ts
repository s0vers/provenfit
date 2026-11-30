import { query } from "@/lib/db/client"
import { learnSoon } from "@/lib/learning/from-use"

export type TaskEvent =
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | {
      type: "step"
      name: string | null
      detail?: string
      since: number
      started: number
      done: DoneStep[]
    }
  | { type: "saved" }
  | { type: "result"; result: TaskResult }
  | { type: "end"; state: "done" | "failed" | "cancelled"; error?: string }

export type AddedLink = {
  link: string
  state: "waiting" | "reading" | "found" | "added" | "failed"
  jobId?: string
  error?: string
}

export type TaskResult = { jobId: string } | { links: AddedLink[] }

export type DoneStep = { name: string; detail?: string; seconds: number }

export type TaskHandle = {
  id: string
  signal: AbortSignal
  text: (text: string) => void
  reasoning: (text: string) => void
  step: (name: string | null, detail?: string) => void
  saved: () => void
  result: (result: TaskResult) => Promise<void>
}

type Live = {
  controller: AbortController
  text: string
  reasoning: string
  step: string | null
  detail?: string
  since: number
  started: number
  done: DoneStep[]
  result?: TaskResult
  listeners: Set<(event: TaskEvent) => void>
}

const perProcess = globalThis as { provenfitTasks?: Map<string, Live> }
const live = (perProcess.provenfitTasks ??= new Map<string, Live>())

const stepOf = (task: Live): TaskEvent => ({
  type: "step",
  name: task.step,
  detail: task.detail,
  since: task.since,
  started: task.started,
  done: task.done,
})

const restarted = "Provenfit restarted before this finished."

export async function runningTask(threadId: string) {
  const rows = await query<{ id: string }>(
    "select id from tasks where thread_id = $1 and state = 'running'",
    [threadId],
  )
  for (const { id } of rows) {
    if (live.has(id)) return id
    await query(
      "update tasks set state = 'failed', error = $2, finished_at = now() where id = $1",
      [id, restarted],
    )
  }
  return null
}

export async function runningTaskOfKind(kind: string) {
  const rows = await query<{ id: string }>(
    "select id from tasks where kind = $1 and thread_id is null and state = 'running'",
    [kind],
  )
  for (const { id } of rows) {
    if (live.has(id)) return id
    await query(
      "update tasks set state = 'failed', error = $2, finished_at = now() where id = $1",
      [id, restarted],
    )
  }
  return null
}

export async function lastTaskOfKind(kind: string) {
  await runningTaskOfKind(kind)
  const [row] = await query<{
    id: string
    state: "running" | "done" | "failed" | "cancelled"
    result: TaskResult | null
    error: string | null
    calls: number
    usd: number | null
  }>(
    `select id, state, result, error,
            (select count(*)::int from model_calls where task_id = tasks.id) as calls,
            (select sum(cost_usd)::float8 from model_calls where task_id = tasks.id) as usd
     from tasks where kind = $1 and thread_id is null order by created_at desc limit 1`,
    [kind],
  )
  return row
    ? {
        id: row.id,
        state: row.state,
        result: row.result,
        error: row.error,
        calls: row.calls,
        usd: row.usd,
      }
    : null
}

export async function runningThreads() {
  const rows = await query<{ id: string; thread_id: string }>(
    "select id, thread_id from tasks where state = 'running' and thread_id is not null",
  )
  return new Set(rows.filter(({ id }) => live.has(id)).map((row) => row.thread_id))
}

export type Ended = ({ state: "failed"; error: string } | { state: "cancelled" }) & {
  pressed: boolean
}

export async function lastEnd(threadId: string): Promise<Ended | null> {
  const [last] = await query<{
    state: string
    error: string | null
    answered: boolean
    pressed: boolean
  }>(
    `select state, error, kind = 'skill' as pressed, exists (
       select 1 from messages where thread_id = $1 and created_at > tasks.finished_at
     ) as answered
     from tasks where thread_id = $1 order by created_at desc limit 1`,
    [threadId],
  )
  if (!last || last.answered) return null
  const { pressed } = last
  if (last.state === "failed") return { state: "failed", error: last.error ?? restarted, pressed }
  return last.state === "cancelled" ? { state: "cancelled", pressed } : null
}

export type TurnSpent = {
  from: string
  to: string
  inputTokens: number
  outputTokens: number
  usd: number | null
  seconds: number
}

export async function turnsSpent(
  threadId: string,
  { from, until }: { from: string | null; until: string | null } = { from: null, until: null },
): Promise<TurnSpent[]> {
  const rows = await query<{
    started_at: Date
    finished_at: Date
    input: number
    output: number
    usd: number | null
  }>(
    `select tasks.started_at, tasks.finished_at,
            sum(input_tokens + cache_read_tokens + cache_write_tokens)::int as input,
            sum(output_tokens)::int as output, sum(cost_usd)::float8 as usd
     from tasks join model_calls on model_calls.task_id = tasks.id
     where tasks.thread_id = $1 and tasks.finished_at is not null
       and ($2::timestamptz is null or tasks.finished_at >= $2::timestamptz)
       and ($3::timestamptz is null or tasks.finished_at < $3::timestamptz)
     group by tasks.id order by tasks.started_at`,
    [threadId, from, until],
  )
  return rows.map((row) => ({
    from: row.started_at.toISOString(),
    to: row.finished_at.toISOString(),
    inputTokens: row.input,
    outputTokens: row.output,
    usd: row.usd,
    seconds: Math.round((row.finished_at.getTime() - row.started_at.getTime()) / 1000),
  }))
}

const uniqueViolation = "23505"
const alreadyRunning = (error: unknown) => (error as { code?: string }).code === uniqueViolation

export async function startTask(
  kind: string,
  threadId: string | null,
  work: (task: TaskHandle) => Promise<void>,
  reason: (error: unknown) => string,
): Promise<string>
export async function startTask(
  kind: string,
  threadId: string | null,
  work: (task: TaskHandle) => Promise<void>,
  reason: (error: unknown) => string,
  options: { first: () => Promise<boolean> },
): Promise<string | null>
export async function startTask(
  kind: string,
  threadId: string | null,
  work: (task: TaskHandle) => Promise<void>,
  reason: (error: unknown) => string,
  { first }: { first?: () => Promise<boolean> } = {},
): Promise<string | null> {
  let id: string
  try {
    ;[{ id }] = await query<{ id: string }>(
      `insert into tasks (kind, thread_id, state, started_at) values ($1, $2, 'running', now())
       returning id`,
      [kind, threadId],
    )
  } catch (error) {
    if (first && alreadyRunning(error)) return null
    throw error
  }
  const task: Live = {
    controller: new AbortController(),
    text: "",
    reasoning: "",
    step: null,
    since: Date.now(),
    started: Date.now(),
    done: [],
    listeners: new Set(),
  }
  live.set(id, task)
  const giveBack = async () => {
    live.delete(id)
    await query("delete from tasks where id = $1", [id])
  }
  try {
    if (first && !(await first())) {
      await giveBack()
      return null
    }
  } catch (error) {
    await giveBack()
    throw error
  }
  const tell = (event: TaskEvent) => task.listeners.forEach((listener) => listener(event))

  const finish = async (state: "done" | "failed" | "cancelled", error?: string) => {
    await query("update tasks set state = $2, error = $3, finished_at = now() where id = $1", [
      id,
      state,
      error ?? null,
    ])
    live.delete(id)
    tell({ type: "end", state, error })
  }

  void work({
    id,
    signal: task.controller.signal,
    text: (text) => {
      task.text = text
      tell({ type: "text", text })
    },
    reasoning: (text) => {
      task.reasoning = text
      tell({ type: "reasoning", text })
    },
    step: (name, detail) => {
      const now = Date.now()
      if (task.step)
        task.done = [
          ...task.done,
          {
            name: task.step,
            detail: task.detail,
            seconds: Math.round((now - task.since) / 1000),
          },
        ]
      task.step = name
      task.detail = detail
      task.since = now
      tell(stepOf(task))
    },
    saved: () => tell({ type: "saved" }),
    result: async (result) => {
      await query("update tasks set result = $2 where id = $1", [id, JSON.stringify(result)])
      task.result = result
      tell({ type: "result", result })
    },
  })
    .then(
      () => finish("done"),
      (error) =>
        task.controller.signal.aborted ? finish("cancelled") : finish("failed", reason(error)),
    )
    .catch(() => {
      live.delete(id)
      tell({ type: "end", state: "failed", error: "The result could not be saved." })
    })
    .finally(learnSoon)
  return id
}

export function stopTask(id: string) {
  live.get(id)?.controller.abort()
}

export async function watchTask(id: string, listener: (event: TaskEvent) => void) {
  const task = live.get(id)
  if (task) {
    listener({ type: "text", text: task.text })
    listener({ type: "reasoning", text: task.reasoning })
    listener(stepOf(task))
    if (task.result) listener({ type: "result", result: task.result })
    task.listeners.add(listener)
    return () => void task.listeners.delete(listener)
  }
  const [row] = await query<{ state: string; error: string | null }>(
    "select state, error from tasks where id = $1",
    [id],
  )
  if (row?.state === "done" || row?.state === "cancelled")
    listener({ type: "end", state: row.state })
  else listener({ type: "end", state: "failed", error: row?.error ?? restarted })
  return () => {}
}
