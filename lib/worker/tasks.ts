import { query } from "@/lib/db/client"

/** What a running task tells whoever is watching it. */
export type TaskEvent =
  /** The reply written so far, whole, so a watcher that joins late or reconnects needs nothing earlier. */
  | { type: "text"; text: string }
  /** The reasoning the model has shown so far, whole, for the same reason. */
  | { type: "reasoning"; text: string }
  /**
   * The tool or skill running now, by name, or null between them. `detail` is what it is working on, such as
   * the page being read or the titles being searched for, so the user sees more than the name of a step.
   * `since` is when it began and `done` is every step finished before it, whole, so a watcher that joins late
   * shows the same list and the same times as one that was there from the start. `started` is when the task
   * began, for how long the whole turn has taken.
   */
  | {
      type: "step"
      name: string | null
      detail?: string
      since: number
      started: number
      done: DoneStep[]
    }
  /** A message was stored in the conversation, so it can be shown before the task ends. */
  | { type: "saved" }
  /** The job a task with no chat stored, such as one added from the Jobs page, as soon as it is stored. */
  | { type: "result"; jobId: string }
  | { type: "end"; state: "done" | "failed" | "cancelled"; error?: string }

/** A step a task has finished, and how long it took. */
export type DoneStep = { name: string; detail?: string; seconds: number }

/** What the work inside a task is given: its id for the record of what it spent, and ways to report and to stop. */
export type TaskHandle = {
  id: string
  signal: AbortSignal
  text: (text: string) => void
  reasoning: (text: string) => void
  step: (name: string | null, detail?: string) => void
  saved: () => void
  /** Keeps the job the task made, for a task with no chat to put a card in. */
  result: (jobId: string) => Promise<void>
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
  jobId?: string
  listeners: Set<(event: TaskEvent) => void>
}

// In development Next can load this module once per route, and they must all see the same running tasks.
const shared = globalThis as { provenfitTasks?: Map<string, Live> }
const live = (shared.provenfitTasks ??= new Map<string, Live>())

const stepOf = (task: Live): TaskEvent => ({
  type: "step",
  name: task.step,
  detail: task.detail,
  since: task.since,
  started: task.started,
  done: task.done,
})

const restarted = "Provenfit restarted before this finished."

/**
 * The task still running for a conversation, or null. A task the database calls running that this process does
 * not hold was cut off by a restart, so it is closed as failed and the conversation is free again.
 */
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

/**
 * The running task of a kind that reports into no chat, such as adding a job, or null. A row this process does
 * not hold was cut off by a restart and is closed as failed, as `runningTask` does for a chat.
 */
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

/**
 * The last task of a kind that reports into no chat: whether it runs, what it made, why it failed, and what its
 * model calls cost. Null when there has been none. A page opened after it ended shows it from this.
 */
export async function lastTaskOfKind(kind: string) {
  await runningTaskOfKind(kind)
  const [row] = await query<{
    id: string
    state: "running" | "done" | "failed" | "cancelled"
    job_id: string | null
    error: string | null
    calls: number
    usd: number | null
  }>(
    `select id, state, result->>'jobId' as job_id, error,
            (select count(*)::int from model_calls where task_id = tasks.id) as calls,
            (select sum(cost_usd)::float8 from model_calls where task_id = tasks.id) as usd
     from tasks where kind = $1 and thread_id is null order by created_at desc limit 1`,
    [kind],
  )
  return row
    ? {
        id: row.id,
        state: row.state,
        jobId: row.job_id,
        error: row.error,
        calls: row.calls,
        usd: row.usd,
      }
    : null
}

/**
 * The chats a task is working in now, for the list of chats. It only reads: a row this process does not hold is
 * left for `runningTask` to close when its chat is opened, and a row with no chat, such as the worker's daily
 * run, is never touched from here.
 */
export async function runningThreads() {
  const rows = await query<{ id: string; thread_id: string }>(
    "select id, thread_id from tasks where state = 'running' and thread_id is not null",
  )
  return new Set(rows.filter(({ id }) => live.has(id)).map((row) => row.thread_id))
}

/**
 * How a conversation's last task ended, when it did not finish: why it failed, or that the user stopped it, and
 * whether a button started it, asking no model, so that taking it again asks none either.
 */
export type Ended = ({ state: "failed"; error: string } | { state: "cancelled" }) & {
  pressed: boolean
}

/**
 * How the conversation's last task ended, when it failed or was stopped and nothing has been said since, or
 * null. A page opened afterwards, as when a button on another page started the work, was not there to be told,
 * so it asks, and offers to go on from there.
 */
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

/** What one finished turn of a conversation used: the tokens sent and written, the cost, and how long it took. */
export type TurnSpent = {
  from: string
  to: string
  inputTokens: number
  outputTokens: number
  /** Null when the model has no known price, as with a model on the user's own computer. */
  usd: number | null
  seconds: number
}

/**
 * What each finished task of a conversation spent, oldest first, summed over its model calls. A task that
 * called no model is left out. The conversation shows it under the reply the task wrote.
 */
export async function turnsSpent(threadId: string): Promise<TurnSpent[]> {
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
     group by tasks.id order by tasks.started_at`,
    [threadId],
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

// Postgres's code for a unique violation: here, another task already running in the conversation.
const alreadyRunning = (error: unknown) => (error as { code?: string }).code === "23505"

/**
 * Starts work for a conversation without waiting for it, and returns its id, or null when it did not start. The
 * work carries on when the request that started it has been answered, so it survives the user leaving the page.
 * `reason` puts a failure into words the user can act on. Work that reports into no chat, such as adding a job
 * from the Jobs page, is given no conversation and keeps what it made with `result`.
 *
 * The task is claimed before anything is stored. `first` then stores what the work answers, such as the user's
 * message, and may decline, which gives the claim back. So when two requests arrive together, the one that
 * finds the conversation busy stores nothing.
 */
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
    // A caller with no `first` stored nothing to give back and has no busy answer to give, so it is an error.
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
  // Held before `first` runs, so a page that looks for the running task meanwhile does not close it as cut off.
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
    result: async (jobId) => {
      // Kept at once, not when the task ends, so a page opened in the middle shows the job already stored.
      await query("update tasks set result = $2 where id = $1", [id, JSON.stringify({ jobId })])
      task.jobId = jobId
      tell({ type: "result", jobId })
    },
  })
    .then(
      () => finish("done"),
      (error) =>
        task.controller.signal.aborted ? finish("cancelled") : finish("failed", reason(error)),
    )
    // Only the database failing gets here. The task must still leave memory, or its conversation stays busy.
    .catch(() => {
      live.delete(id)
      tell({ type: "end", state: "failed", error: "The result could not be saved." })
    })
  return id
}

/** Stops a running task. Work that is between two model calls stops at the next one. */
export function stopTask(id: string) {
  live.get(id)?.controller.abort()
}

/**
 * Tells `listener` everything a task reports from now on, starting with where it stands. A task that is no
 * longer running reports how it ended at once. Returns the way to stop listening.
 */
export async function watchTask(id: string, listener: (event: TaskEvent) => void) {
  const task = live.get(id)
  if (task) {
    listener({ type: "text", text: task.text })
    listener({ type: "reasoning", text: task.reasoning })
    listener(stepOf(task))
    if (task.jobId) listener({ type: "result", jobId: task.jobId })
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
