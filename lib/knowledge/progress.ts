import "server-only"

import { currentTask } from "@/lib/tasks"

/** Marks the step an upload task is on. Outside a task, as in the eval scripts, it does nothing. */
export const step = (stage: string, detail: string) =>
  void currentTask()?.stage(stage, "running", detail)

/** A cancel during extraction stops the upload before it writes any fact. */
export const unlessCancelled = () => currentTask()?.signal.throwIfAborted()
