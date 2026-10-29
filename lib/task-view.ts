import type { TaskKind } from "@/lib/tasks"
import type { TaskStage, TaskState } from "@/lib/task-state"

/** What the sidebar calls a running task. */
export const taskLabels: Record<TaskKind, string> = {
  search: "Search",
  paste: "Paste",
  write: "Write",
  revise: "Improve",
  undo: "Undo",
  ats: "ATS score",
  check: "Claim check",
  score: "Fit score",
  resume: "Resume upload",
  document: "Upload",
}

export type StagePlan = readonly { id: string; label: string }[]

/**
 * The stages a kind always goes through, in order, for the stage strip. A kind with one step, or with steps that
 * depend on the input such as ATS rounds, has none and shows only its current stage line. Stages outside the
 * plan, such as the writer's inside a paste, still show on that line.
 */
export const stagePlans: Partial<Record<TaskKind, StagePlan>> = {
  search: [
    { id: "fetch", label: "Fetch" },
    { id: "embed", label: "Embed" },
    { id: "rank", label: "Rank" },
    { id: "rerank", label: "Rerank" },
    { id: "judge", label: "Review" },
    { id: "generate", label: "Write" },
  ],
  paste: [
    { id: "read", label: "Read" },
    { id: "review", label: "Review" },
    { id: "write", label: "Write" },
  ],
  write: [
    { id: "evidence", label: "Evidence" },
    { id: "draft", label: "Draft" },
    { id: "check", label: "Check" },
    { id: "fit", label: "Layout" },
  ],
  resume: [
    { id: "read", label: "Read" },
    { id: "extract", label: "Extract" },
    { id: "facts", label: "Merge" },
    { id: "embed", label: "Embed" },
    { id: "conflicts", label: "Conflicts" },
  ],
  document: [
    { id: "read", label: "Read" },
    { id: "extract", label: "Extract" },
    { id: "embed", label: "Embed" },
    { id: "facts", label: "Save" },
    { id: "conflicts", label: "Conflicts" },
  ],
}

export type StripStatus = TaskStage["status"] | "pending"

/**
 * Each planned stage with where it stands. A stage left running once a later one moved, or once the task is
 * done, is done: uploads mark only the step they start. One never reached before a later one moved was skipped,
 * as when a cached file needs no extraction. The stage a failed task stopped on is failed; a cancelled one's is
 * skipped.
 */
export function stripStages(
  plan: StagePlan,
  task: Pick<TaskState<unknown>, "status" | "stages">
) {
  const seen = new Map(task.stages.map((s) => [s.stage, s]))
  const last = plan.findLastIndex((p) => seen.has(p.id))
  return plan.map(({ id, label }, i) => {
    const stage = seen.get(id)
    let status: StripStatus =
      stage?.status ?? (i < last ? "skipped" : "pending")
    if (status === "running" && (i < last || task.status === "done"))
      status = "done"
    else if (status === "running" && task.status !== "running")
      status = task.status === "failed" ? "failed" : "skipped"
    return { id, label, status, detail: stage?.detail ?? "" }
  })
}

/** A running task as the sidebar lists it. */
export type LiveTaskView = {
  id: string
  kind: TaskKind
  subject: string
  stage: string | null
  detail: string | null
  createdAt: string | Date
  /** The search run the task saves into, or that a write started from. */
  runId: string | null
  /** For a write, the application once it exists. */
  applicationId: string | null
}

/** The page that shows the task's subject, so its sidebar entry leads back to it. */
export function taskHref(
  task: Pick<LiveTaskView, "subject" | "runId" | "applicationId">
) {
  const [scope, id] = task.subject.split(/:(.*)/)
  const run = task.runId
    ? `/search?run=${encodeURIComponent(task.runId)}`
    : "/search"
  switch (scope) {
    case "search":
      return run
    case "application":
      return `/applications/${encodeURIComponent(id)}`
    case "posting":
      return task.applicationId
        ? `/applications/${encodeURIComponent(task.applicationId)}`
        : run
    case "knowledge":
      return "/profile"
    default:
      // A paste's subject is a hash; the Applications page follows the newest live paste.
      return "/applications"
  }
}
