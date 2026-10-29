import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
} from "react"

import {
  elapsed,
  foldTask,
  followTask,
  initialTask,
  MISSING,
  type TaskEvent,
  type TaskState,
} from "@/lib/task-state"

export type Task<State = undefined> = TaskState<State> & {
  cancel(): Promise<void>
}

/**
 * Follows a task from its first event to its terminal one, across dropped streams and restarts. The generic
 * events fold into the task's fields; every other event goes to reduce, which builds `state` from `initial`.
 * With no task id it stays idle.
 */
export function useTask<State = undefined>(
  taskId: string | null | undefined,
  {
    reduce,
    initial,
  }: {
    reduce?: (state: State, event: TaskEvent) => State
    initial?: State
  } = {}
): Task<State> {
  const [following, setFollowing] = useState(taskId)
  const [task, setTask] = useState(() => initialTask(taskId, initial as State))
  // A new id starts from scratch, in the same render, so the old task's state never shows under the new one.
  if (following !== taskId) {
    setFollowing(taskId)
    setTask(initialTask(taskId, initial as State))
  }

  const apply = useEffectEvent((event: TaskEvent) =>
    setTask((current) => foldTask(current, event, reduce))
  )
  const lost = useEffectEvent(() =>
    setTask((current) => ({ ...current, status: "missing", error: MISSING }))
  )
  useEffect(() => {
    if (!taskId) return
    const controller = new AbortController()
    void followTask(taskId, apply, { signal: controller.signal }).then(
      (how) => {
        if (how === "missing") lost()
      }
    )
    return () => controller.abort()
  }, [taskId])

  // Elapsed time moves while nothing else does, so a running task ticks once a second.
  const [now, setNow] = useState(() => Date.now())
  const running = task.status === "running"
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])

  const cancel = useCallback(async () => {
    if (!taskId) return
    const response = await fetch(
      `/api/tasks/${encodeURIComponent(taskId)}/cancel`,
      { method: "POST" }
    )
    // A task that is already gone has nothing left to stop.
    if (response.ok || response.status === 404) return
    const data = await response.json().catch(() => ({}))
    throw new Error(data.error ?? `Cancel failed with HTTP ${response.status}`)
  }, [taskId])

  return useMemo(
    () => ({
      ...task,
      elapsedMs: running ? elapsed(task, now) : task.elapsedMs,
      cancel,
    }),
    [task, running, now, cancel]
  )
}
