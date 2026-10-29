import { readNdjson } from "@/lib/ndjson"
import type { TaskKind } from "@/lib/tasks"

/** A line of a task's event stream: `{ seq, type, at, ...payload }`. A ping has only `type`. */
export type TaskEvent = {
  seq?: number
  type: string
  at?: string | Date
  [field: string]: unknown
}

const TERMINAL = new Set(["done", "failed", "cancelled"])
export const isTerminal = (type: string) => TERMINAL.has(type)

export type TaskStage = {
  stage: string
  status: "running" | "done" | "skipped" | "failed"
  detail: string
}
export type TaskWarning = { code: string; message: string; step: string }

export type TaskState<State = undefined> = {
  /** idle: no task to follow. missing: the server has no such task. */
  status: "idle" | "running" | "done" | "failed" | "cancelled" | "missing"
  /** From the started event, which picks the stage strip. */
  kind: TaskKind | null
  /** The stage that moved last. */
  stage: TaskStage | null
  /** Each stage once, in the order it first moved. */
  stages: TaskStage[]
  startedAt: string | null
  /** When the terminal event was written. */
  endedAt: string | null
  /** From startedAt to endedAt, or to now while the task runs. The hook ticks it once a second. */
  elapsedMs: number
  tokens: number
  costUsd: number
  warnings: TaskWarning[]
  error: string | null
  result: unknown
  /** The last seq folded in; an event at or before it is a repeat and changes nothing. */
  seq: number
  /** What the kind's own reducer built from its own events. */
  state: State
}

export const MISSING = "This task no longer exists."

export function initialTask<State>(
  taskId: string | null | undefined,
  state: State
): TaskState<State> {
  return {
    status: taskId ? "running" : "idle",
    kind: null,
    stage: null,
    stages: [],
    startedAt: null,
    endedAt: null,
    elapsedMs: 0,
    tokens: 0,
    costUsd: 0,
    warnings: [],
    error: null,
    result: null,
    seq: 0,
    state,
  }
}

const text = (value: unknown) => (typeof value === "string" ? value : "")
const count = (value: unknown) => (typeof value === "number" ? value : 0)
const time = (value: unknown) => (value ? String(value) : null)

/** How long the task has run: to its terminal event once it has one, to now until then. */
export function elapsed(
  task: Pick<TaskState<unknown>, "startedAt" | "endedAt">,
  now: number
) {
  if (!task.startedAt) return 0
  const end = task.endedAt ? Date.parse(task.endedAt) : now
  return Math.max(0, end - Date.parse(task.startedAt))
}

/** Folds the generic events into the task state and hands every other event to the kind's own reducer. */
export function foldTask<State>(
  task: TaskState<State>,
  event: TaskEvent,
  reduce?: (state: State, event: TaskEvent) => State
): TaskState<State> {
  if (typeof event.seq === "number") {
    if (event.seq <= task.seq) return task
    task = { ...task, seq: event.seq }
  }
  switch (event.type) {
    case "started":
      return {
        ...task,
        kind: (text(event.kind) as TaskKind) || null,
        startedAt: time(event.at),
      }
    case "stage": {
      const stage: TaskStage = {
        stage: text(event.stage),
        status: event.status as TaskStage["status"],
        detail: text(event.detail),
      }
      const at = task.stages.findIndex((s) => s.stage === stage.stage)
      const stages =
        at === -1
          ? [...task.stages, stage]
          : task.stages.map((s, i) => (i === at ? stage : s))
      return { ...task, stage, stages }
    }
    case "progress":
    case "retry":
    case "ping":
      return task
    case "usage":
      return {
        ...task,
        tokens:
          task.tokens + count(event.inputTokens) + count(event.outputTokens),
        costUsd: task.costUsd + count(event.costUsd),
      }
    case "warning":
      return {
        ...task,
        warnings: [
          ...task.warnings,
          {
            code: text(event.code),
            message: text(event.message),
            step: text(event.step),
          },
        ],
      }
    case "done":
      return ended(task, event, {
        status: "done",
        result: event.result ?? null,
      })
    case "failed":
      return ended(task, event, {
        status: "failed",
        error: text(event.message),
      })
    case "cancelled":
      // A user's cancel needs no message; the deadline says where it stopped.
      return ended(task, event, {
        status: "cancelled",
        error: text(event.message) || null,
      })
    default:
      return reduce ? { ...task, state: reduce(task.state, event) } : task
  }
}

function ended<State>(
  task: TaskState<State>,
  event: TaskEvent,
  end: Partial<TaskState<State>>
): TaskState<State> {
  const done = { ...task, ...end, endedAt: time(event.at) }
  return { ...done, elapsedMs: elapsed(done, Date.now()) }
}

const BACKOFF_MS = [1000, 2000, 4000, 8000, 10_000]

/** Resolves after ms, or at once when the signal aborts. */
export const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(done, ms)
    signal.addEventListener("abort", done, { once: true })
    function done() {
      clearTimeout(timer)
      signal.removeEventListener("abort", done)
      resolve()
    }
  })

/**
 * Follows a task's event stream until its terminal event, handing each event to onEvent once and in order.
 * A stream that ends early, after a restart or a proxy cut, is opened again after the last seq, backing off
 * 1, 2, 4 up to 10 s while nothing new arrives. Resolves to how it stopped.
 */
export async function followTask(
  taskId: string,
  onEvent: (event: TaskEvent) => void,
  {
    signal,
    after = 0,
    fetch = globalThis.fetch,
    wait = pause,
  }: {
    signal: AbortSignal
    /** Resume after this seq, such as the last one a server-rendered state already holds. */
    after?: number
    fetch?: typeof globalThis.fetch
    wait?: (ms: number, signal: AbortSignal) => Promise<void>
  }
): Promise<"ended" | "missing" | "aborted"> {
  let misses = 0
  while (!signal.aborted) {
    let ended = false
    let moved = false
    try {
      const response = await fetch(
        `/api/tasks/${encodeURIComponent(taskId)}/events?after=${after}`,
        { signal }
      )
      if (response.status === 404) return "missing"
      if (response.ok)
        await readNdjson(
          response,
          (raw) => {
            const event = raw as TaskEvent
            if (ended || typeof event.seq !== "number" || event.seq <= after)
              return
            after = event.seq
            moved = true
            if (isTerminal(event.type)) ended = true
            onEvent(event)
          },
          signal
        )
    } catch (error) {
      if (!signal.aborted)
        console.warn(
          `Lost the stream of task ${taskId}: ${(error as Error).message}`
        )
    }
    if (ended) return "ended"
    if (signal.aborted) break
    if (moved) misses = 0
    await wait(BACKOFF_MS[Math.min(misses++, BACKOFF_MS.length - 1)], signal)
  }
  return "aborted"
}
