import "server-only"

import { query, transaction } from "@/lib/db"
import { newId } from "@/lib/store"
import {
  currentTask,
  fallible,
  shared,
  storage,
  type StageStatus,
  type TaskContext,
  withTask,
} from "@/lib/tasks/context"

export {
  currentTask,
  fallible,
  shared,
  withTask,
  type StageStatus,
  type TaskContext,
}

export type TaskKind =
  | "search"
  | "paste"
  | "write"
  | "review"
  | "revise"
  | "undo"
  | "ats"
  | "check"
  | "score"
  | "resume"
  | "document"
export type TaskStatus = "running" | "done" | "failed" | "cancelled"

const MINUTE = 60_000
/** Stored as deadline_at when a task starts. It replaces the route's maxDuration, which nothing enforces under next start. */
const BUDGET_MS: Record<TaskKind, number> = {
  search: 15 * MINUTE,
  paste: 6 * MINUTE,
  write: 6 * MINUTE,
  review: 3 * MINUTE,
  revise: 6 * MINUTE,
  undo: 3 * MINUTE,
  ats: 3 * MINUTE,
  check: 3 * MINUTE,
  score: 3 * MINUTE,
  resume: 6 * MINUTE,
  document: 6 * MINUTE,
}

const HEARTBEAT_MS = 15_000
/** A running task whose heartbeat is older than this has lost its process. Three missed beats, so a busy one is not. */
const STALE = "interval '45 seconds'"
export const RESTARTED = "Provenfit restarted during this run"

export class TaskCancelled extends Error {
  by: "user" | "deadline"
  constructor(by: "user" | "deadline", message = "The task was cancelled.") {
    super(message)
    this.by = by
  }
}

type Running = {
  controller: AbortController
  /** Every write for this task goes through here in order, so parallel emits never race for a seq. */
  chain: Promise<unknown>
  settled: Promise<void>
}

// On globalThis so a route handler loaded by another module instance, or after a hot reload, still finds the task.
const globalForRunner = globalThis as unknown as {
  provenfitTasks?: Map<string, Running>
}
const running = (globalForRunner.provenfitTasks ??= new Map<string, Running>())

function enqueue<T>(entry: Running, step: () => Promise<T>): Promise<T> {
  const next = entry.chain.then(step)
  entry.chain = next.catch(() => undefined)
  return next
}

/** Refuses anything after the terminal event: once the status has changed, the insert matches no row. */
async function append(id: string, type: string, payload: object) {
  try {
    const [row] = await query<{ seq: number }>(
      `insert into task_events (task_id, seq, type, payload)
       select $1, coalesce((select max(seq) from task_events where task_id = $1), 0) + 1, $2, $3
       where exists (select 1 from tasks where id = $1 and status = 'running')
       returning seq`,
      [id, type, JSON.stringify(payload)]
    )
    return row?.seq
  } catch (error) {
    // A lost progress line must not fail the work, and callers often emit without awaiting.
    console.warn(
      `Task ${id}: could not save its ${type} event: ${messageOf(error)}`
    )
    return undefined
  }
}

type Ending = {
  status: Exclude<TaskStatus, "running">
  payload: object
  result?: unknown
  error?: string
}

/**
 * Writes the terminal event and the row's new status in one transaction, so a reader that sees the status
 * always finds the event. Only a running task ends, and with onlyIfStale only one whose process stopped beating.
 */
function end(id: string, ending: Ending, onlyIfStale = false) {
  return transaction(async (client) => {
    const { rowCount } = await client.query(
      `update tasks set status = $2, result = $3, error = $4, finished_at = now()
       where id = $1 and status = 'running' ${onlyIfStale ? `and heartbeat_at < now() - ${STALE}` : ""}`,
      [
        id,
        ending.status,
        ending.result === undefined ? null : JSON.stringify(ending.result),
        ending.error ?? null,
      ]
    )
    if (!rowCount) return false
    await client.query(
      `insert into task_events (task_id, seq, type, payload)
       select $1, coalesce(max(seq), 0) + 1, $2, $3 from task_events where task_id = $1`,
      [id, ending.status, JSON.stringify(ending.payload)]
    )
    // Linked records follow: a search's run is still marked running when its task fails, is cancelled, or loses
    // its process. A run the work already finished keeps its own status.
    if (ending.status !== "done")
      await client.query(
        `update runs set status = $2, doc = doc || jsonb_strip_nulls(jsonb_build_object('status', $2::text, 'error', $3::text))
         where task_id = $1 and status = 'running'`,
        [id, ending.status, ending.error ?? null]
      )
    return true
  })
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

function duration(ms: number) {
  const minutes = Math.round(ms / MINUTE)
  if (minutes >= 1) return `${minutes} minute${minutes === 1 ? "" : "s"}`
  const seconds = Math.round(ms / 1000)
  return `${seconds} second${seconds === 1 ? "" : "s"}`
}

/**
 * Claims the subject and runs work detached from the caller. A second start on a subject with a live task gets
 * that task's id instead, so the page can follow it.
 */
export async function startTask<Result>(
  kind: TaskKind,
  {
    subject,
    input = {},
    budgetMs = BUDGET_MS[kind],
  }: { subject: string; input?: object; budgetMs?: number },
  work: (task: TaskContext) => Promise<Result>
): Promise<{ taskId: string } | { conflict: string }> {
  const id = newId()
  for (;;) {
    const [claimed] = await query<{ id: string }>(
      `insert into tasks (id, kind, subject, input, deadline_at)
       values ($1, $2, $3, $4, now() + $5 * interval '1 millisecond')
       on conflict (subject) where status = 'running' do nothing
       returning id`,
      [id, kind, subject, JSON.stringify(input), budgetMs]
    )
    if (claimed) break
    const [live] = await query<{ id: string }>(
      "select id from tasks where subject = $1 and status = 'running'",
      [subject]
    )
    // The live task can end between the two queries; then the subject is free and the claim goes again.
    if (live) return { conflict: live.id }
  }
  run(id, kind, budgetMs, work)
  return { taskId: id }
}

function run<Result>(
  id: string,
  kind: TaskKind,
  budgetMs: number,
  work: (task: TaskContext) => Promise<Result>
) {
  const controller = new AbortController()
  const entry: Running = {
    controller,
    chain: Promise.resolve(),
    settled: Promise.resolve(),
  }
  running.set(id, entry)

  let stage: string | undefined
  const emit = (type: string, payload: object = {}) =>
    enqueue(entry, () => append(id, type, payload))
  const task: TaskContext = {
    id,
    signal: controller.signal,
    emit,
    warn: (code, message, step) => emit("warning", { code, message, step }),
    stage: (name, status, detail) => {
      if (status === "running") stage = name
      return emit("stage", { stage: name, status, detail })
    },
  }

  const stopAtDeadline = () =>
    controller.abort(
      new TaskCancelled(
        "deadline",
        `Stopped after ${duration(budgetMs)} at ${stage ?? "the start"}.`
      )
    )
  const deadline = setTimeout(stopAtDeadline, budgetMs)
  const heartbeat = setInterval(async () => {
    try {
      const [row] = await query<{ cancelled: boolean; overdue: boolean }>(
        `update tasks set heartbeat_at = now() where id = $1 and status = 'running'
         returning cancel_requested_at is not null as cancelled, deadline_at <= now() as overdue`,
        [id]
      )
      // Another process failed it as an orphan; stop the work, since nothing it writes would be kept.
      if (!row) controller.abort(new Error("This task already ended."))
      else if (row.cancelled) controller.abort(new TaskCancelled("user"))
      else if (row.overdue) stopAtDeadline()
    } catch (error) {
      console.warn(`Task ${id}: heartbeat failed: ${messageOf(error)}`)
    }
  }, HEARTBEAT_MS)
  deadline.unref()
  heartbeat.unref()

  const cancelled = (): Ending => {
    const reason: unknown = controller.signal.reason
    // By field, not instanceof: another copy of this module may have made the reason.
    return (reason as { by?: unknown } | null)?.by === "deadline"
      ? {
          status: "cancelled",
          payload: { by: "deadline", message: messageOf(reason) },
          error: messageOf(reason),
        }
      : { status: "cancelled", payload: { by: "user" } }
  }
  const failed = (message: string, step: unknown): Ending => ({
    status: "failed",
    payload: {
      message,
      step: typeof step === "string" ? step : (stage ?? null),
    },
    error: message,
  })
  // Registered before work runs, so it fires ahead of any listener the work adds.
  const aborted = new Promise<Ending>((resolve) =>
    controller.signal.addEventListener("abort", () => resolve(cancelled()), {
      once: true,
    })
  )

  void emit("started", { kind })
  const outcome = storage
    .run(task, async () => work(task))
    .then(
      (result): Ending => ({ status: "done", payload: { result }, result }),
      (error: unknown): Ending =>
        controller.signal.aborted
          ? cancelled()
          : failed(messageOf(error), (error as { step?: unknown } | null)?.step)
    )
  // Work that ignores its signal keeps running after a cancel or the deadline, but the task ends at once and
  // frees its subject. Whatever the work emits later is dropped by the append guard.
  entry.settled = Promise.race([outcome, aborted])
    .then((ending) =>
      enqueue(entry, () =>
        end(id, ending).catch((error) =>
          // A result that cannot be stored, such as a BigInt, must not leave the subject locked until a restart.
          end(
            id,
            failed(`Could not save the result: ${messageOf(error)}`, null)
          )
        )
      )
    )
    .then(
      () => undefined,
      (error) =>
        console.warn(`Task ${id}: could not save its end: ${messageOf(error)}`)
    )
    .finally(() => {
      clearTimeout(deadline)
      clearInterval(heartbeat)
      running.delete(id)
    })
}

/**
 * Marks the task for cancel and returns its status afterwards. When this process runs it, the task has ended by
 * then: 'cancelled', or 'done' or 'failed' if it finished first. 'running' means another process owns it and stops
 * it on its next heartbeat. Undefined means there is no such task.
 */
export async function cancelTask(id: string): Promise<TaskStatus | undefined> {
  await query(
    `update tasks set cancel_requested_at = coalesce(cancel_requested_at, now())
     where id = $1 and status = 'running'`,
    [id]
  )
  const entry = running.get(id)
  if (entry) {
    entry.controller.abort(new TaskCancelled("user"))
    await entry.settled
  }
  const [row] = await query<{ status: TaskStatus }>(
    "select status from tasks where id = $1",
    [id]
  )
  return row?.status
}

/** Resolves once a task this process runs has written its terminal event. */
export const untilSettled = (id: string) =>
  running.get(id)?.settled ?? Promise.resolve()

/** Fails the task if it is still running and its process stopped beating. Resolves to whether it did. */
const failIfStale = (id: string) =>
  end(
    id,
    {
      status: "failed",
      payload: { message: RESTARTED, step: null },
      error: RESTARTED,
    },
    true
  )

/**
 * Fails every running task whose process stopped beating. A live heartbeat from another process sharing the
 * database, such as Docker next to npm run dev, is left alone.
 */
export async function failOrphans() {
  const stale = await query<{ id: string }>(
    `select id from tasks where status = 'running' and heartbeat_at < now() - ${STALE}`
  )
  let failed = 0
  for (const { id } of stale) if (await failIfStale(id)) failed++
  return failed
}

export type TaskRow = {
  id: string
  kind: TaskKind
  subject: string
  status: TaskStatus
  result: unknown
  error: string | null
  createdAt: Date
  heartbeatAt: Date
  finishedAt: Date | null
  deadlineAt: Date
  cancelRequestedAt: Date | null
}

/**
 * Reads a task after applying the orphan rule to it, so an open page sees a dead process's task fail within 45 s
 * without a restart. Undefined means there is no such task.
 */
export async function readTask(id: string): Promise<TaskRow | undefined> {
  const select = () =>
    query<TaskRow & { stale: boolean }>(
      `select id, kind, subject, status, result, error, created_at as "createdAt", heartbeat_at as "heartbeatAt",
         finished_at as "finishedAt", deadline_at as "deadlineAt", cancel_requested_at as "cancelRequestedAt",
         status = 'running' and heartbeat_at < now() - ${STALE} as stale
       from tasks where id = $1`,
      [id]
    )
  let [row] = await select()
  if (row?.stale) {
    await failIfStale(id)
    ;[row] = await select()
  }
  if (!row) return undefined
  const { stale, ...task } = row
  return task
}

/** The running task on a subject, after applying the orphan rule to it. Undefined when the subject is free. */
export async function liveTask(subject: string) {
  const [live] = await query<{ id: string; input: unknown }>(
    "select id, input from tasks where subject = $1 and status = 'running'",
    [subject]
  )
  const task = live && (await readTask(live.id))
  return task?.status === "running" ? { ...task, input: live.input } : undefined
}

/**
 * Runs from before tasks have no task_id, so no orphan check reaches them. One still marked running was cut off
 * by a restart. Searches outside the app, such as the search eval, save their run again when they go on.
 */
export async function repairLegacyRuns() {
  const repaired = await query<{ id: string }>(
    `update runs set status = 'failed', doc = doc || jsonb_build_object('status', 'failed', 'error', $1::text)
     where task_id is null and status = 'running'
     returning id`,
    [RESTARTED]
  )
  return repaired.length
}

/** Task rows stay; the events of tasks that finished over 30 days ago go. */
export async function pruneTaskEvents() {
  await query(
    `delete from task_events where task_id in
       (select id from tasks where finished_at < now() - interval '30 days')`
  )
}
