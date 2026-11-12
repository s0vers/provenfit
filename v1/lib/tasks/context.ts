import "server-only"

import { AsyncLocalStorage } from "node:async_hooks"

import type { WarningCode, Warnings } from "@/lib/domain"

export type StageStatus = "running" | "done" | "skipped" | "failed"

/** What code deep in a task's call tree reads through currentTask(), instead of taking a new parameter. */
export type TaskContext = {
  id: string
  signal: AbortSignal
  /** Appends an event. Resolves to its seq, or undefined when the task has already ended. */
  emit(type: string, payload?: object): Promise<number | undefined>
  warn(
    code: WarningCode,
    message: string,
    step: string
  ): Promise<number | undefined>
  stage(
    stage: string,
    status: StageStatus,
    detail?: string
  ): Promise<number | undefined>
}

// On globalThis, like the database pool: route handlers, instrumentation and hot reloads can each load their
// own copy of this module, and a second instance would make currentTask() lose the task mid-run.
const globalForTasks = globalThis as unknown as {
  provenfitTaskStorage?: AsyncLocalStorage<TaskContext>
}
export const storage = (globalForTasks.provenfitTaskStorage ??=
  new AsyncLocalStorage<TaskContext>())

/** The task this code runs in, or undefined in evals, scripts, chat and shared work. */
export const currentTask = () => storage.getStore()

/**
 * Runs work outside any task: no signal, no events. Any promise kept beyond one task's lifetime, such as a
 * process-wide cache, is created in here, so cancelling the task that started it cannot break it for the rest.
 */
export const shared = <T>(work: () => T): T => storage.exit(work)

/** Joins a timeout with the task's signal, so a cancel stops the work at once. Shared work keeps the timeout alone. */
export function withTask(timeout: AbortSignal) {
  const task = currentTask()
  return task ? AbortSignal.any([task.signal, timeout]) : timeout
}

/**
 * Runs a step the work can go on without. A throw becomes a warning event on the task, or a log line outside one,
 * and the step's result is undefined. With `into`, the outcome is also kept there for the record that stores it:
 * the message on a throw, and the code deleted on success. A cancel is not a failed step, so it still throws.
 */
export async function fallible<T>(
  step: string,
  code: WarningCode,
  work: () => Promise<T>,
  into?: Warnings
): Promise<T | undefined> {
  const task = currentTask()
  try {
    const value = await work()
    if (into) delete into[code]
    return value
  } catch (error) {
    if (task?.signal.aborted) throw error
    const message = error instanceof Error ? error.message : String(error)
    if (task) void task.warn(code, message, step)
    else console.warn(`${step} failed (${code}): ${message}`)
    if (into) into[code] = message
    return undefined
  }
}
