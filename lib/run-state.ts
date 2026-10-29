import type {
  JobMark,
  JobPosting,
  Judgement,
  PipelineEvent,
  RankedJob,
  Run,
  SearchCriteria,
  SourceResult,
  StageId,
} from "@/lib/domain"
import type { TaskEvent, TaskState } from "@/lib/task-state"

export type StageState = {
  status: "pending" | "running" | "done" | "skipped"
  detail: string
}

export type RunState = {
  status: "idle" | "running" | "done" | "error"
  runId: string | null
  criteria: SearchCriteria | null
  error: string | null
  stages: Record<StageId, StageState>
  sources: SourceResult[]
  hiddenSeen: number
  hiddenDecided: number
  hiddenIneligible: number
  hiddenClosed: number
  home: string
  jobs: JobPosting[]
  ranked: RankedJob[]
  judging: string[]
  judged: Record<string, Judgement>
  failures: Record<string, string>
  applications: Record<string, string>
  /** When each application event of a followed task was stored, so a replay can tell old ones from new. */
  writtenAt: Record<string, string>
  verdicts: Record<string, JobMark>
}

const pending: StageState = { status: "pending", detail: "" }

export const idleState: RunState = {
  status: "idle",
  runId: null,
  criteria: null,
  error: null,
  stages: {
    fetch: pending,
    embed: pending,
    rank: pending,
    rerank: pending,
    judge: pending,
    generate: pending,
  },
  sources: [],
  hiddenSeen: 0,
  hiddenDecided: 0,
  hiddenIneligible: 0,
  hiddenClosed: 0,
  home: "",
  jobs: [],
  ranked: [],
  judging: [],
  judged: {},
  failures: {},
  applications: {},
  writtenAt: {},
  verdicts: {},
}

export type RunAction =
  | PipelineEvent
  | { type: "application-added"; jobId: string; applicationId: string }
  | { type: "verdict"; jobId: string; mark: JobMark | null }
  | WriteFailed

/** Writing an application failed after its posting was judged; the UI reads failures[jobId]. */
export type WriteFailed = {
  type: "write-failed"
  jobId: string
  message: string
}

export function runReducer(state: RunState, action: RunAction): RunState {
  switch (action.type) {
    case "run":
      return { ...state, runId: action.runId, criteria: action.criteria }
    case "stage":
      return {
        ...state,
        stages: {
          ...state.stages,
          [action.stage]: { status: action.status, detail: action.detail },
        },
      }
    case "sources":
      return { ...state, sources: action.results }
    case "memory":
      return {
        ...state,
        hiddenSeen: action.hidden,
        hiddenDecided: action.decided,
      }
    case "closed":
      return { ...state, hiddenClosed: action.hidden }
    case "eligibility":
      return {
        ...state,
        hiddenIneligible: state.hiddenIneligible + action.hidden,
        home: action.home,
      }
    case "ranked":
      return { ...state, jobs: action.jobs, ranked: action.ranked }
    case "reranked":
      return { ...state, jobs: action.jobs, ranked: action.ranked }
    case "judging":
      return { ...state, judging: [...state.judging, action.jobId] }
    case "judged":
      return {
        ...state,
        judging: state.judging.filter((id) => id !== action.jobId),
        judged: { ...state.judged, [action.jobId]: action.judgement },
      }
    case "judge-failed":
    case "write-failed":
      return {
        ...state,
        judging: state.judging.filter((id) => id !== action.jobId),
        failures: { ...state.failures, [action.jobId]: action.message },
      }
    case "application":
    case "application-added":
      return {
        ...state,
        applications: {
          ...state.applications,
          [action.jobId]: action.applicationId,
        },
      }
    case "verdict": {
      const verdicts = { ...state.verdicts }
      if (action.mark) verdicts[action.jobId] = action.mark
      else delete verdicts[action.jobId]
      return { ...state, verdicts }
    }
    case "done":
      return { ...state, status: "done", judging: [] }
    case "error":
      return { ...state, status: "error", error: action.message, judging: [] }
    default:
      return state
  }
}

/** Builds a search's view from its task's events, which a page replays from the first one. */
export function searchReducer(state: RunState, event: TaskEvent) {
  const next = runReducer(state, event as unknown as RunAction)
  return event.type === "application" && event.at
    ? {
        ...next,
        writtenAt: {
          ...next.writtenAt,
          [String(event.jobId)]: String(event.at),
        },
      }
    : next
}

/** Applications written since the page began following, leaving out those a replay brings back. */
export const writtenSince = (state: RunState, since: number) =>
  Object.entries(state.writtenAt)
    .filter(([, at]) => Date.parse(at) >= since)
    .map(([jobId]) => jobId)

/** A search followed as a task: its own events built `state`, and the task says where it stands. */
export function runFromTask(task: TaskState<RunState>): RunState {
  const running = task.status === "running"
  const stages = { ...task.state.stages }
  // A stage still moving when the task ended never finished, as a stored run shows it.
  for (const s of task.stages)
    if (s.stage in stages)
      stages[s.stage as StageId] = {
        status:
          s.status === "failed" || (s.status === "running" && !running)
            ? "skipped"
            : s.status,
        detail: s.detail,
      }
  return {
    ...task.state,
    status: running ? "running" : task.status === "done" ? "done" : "error",
    error: task.error,
    stages,
    judging: running ? task.state.judging : [],
  }
}

/** Rebuilds the view state of a stored run. A run still marked running shows as running, not finished. */
export function stateFromRun(
  run: Run,
  verdicts: Record<string, JobMark> = {}
): RunState {
  const judgedCount = Object.keys(run.judged).length
  const written = Object.keys(run.applications).length
  const done = (detail: string): StageState => ({ status: "done", detail })
  return {
    ...idleState,
    status:
      run.status === "running"
        ? "running"
        : run.status === "done"
          ? "done"
          : "error",
    runId: run.id,
    criteria: run.criteria,
    error: run.error ?? (run.status === "cancelled" ? "Cancelled." : null),
    stages: {
      fetch: done(
        `${run.sources.reduce((n, s) => n + s.count, 0)} postings from ${run.sources.filter((s) => s.count).length} boards`
      ),
      embed: run.jobs.length
        ? done("Postings embedded")
        : { status: "skipped", detail: "No postings" },
      rank: run.ranked.length
        ? done(`Top ${run.ranked.length} kept for review`)
        : { status: "skipped", detail: "No postings" },
      rerank: run.ranked.some((r) => r.rerank !== undefined)
        ? done("Reordered by fit")
        : { status: "skipped", detail: "Retrieval order kept" },
      judge: judgedCount
        ? done(`${judgedCount} reviewed`)
        : { status: "skipped", detail: "Nothing reviewed" },
      generate: written
        ? done(
            `${written} ${written === 1 ? "application" : "applications"} written`
          )
        : { status: "skipped", detail: "None written" },
    },
    sources: run.sources,
    hiddenSeen: run.hiddenSeen ?? 0,
    hiddenDecided: run.hiddenDecided ?? 0,
    hiddenIneligible: run.hiddenIneligible ?? 0,
    hiddenClosed: run.hiddenClosed ?? 0,
    home: "",
    jobs: run.jobs,
    ranked: run.ranked,
    judged: run.judged,
    applications: run.applications,
    verdicts,
  }
}

/** Reviewed postings first by score, then the rest in retrieval order. */
export function orderedJobs(state: RunState): JobPosting[] {
  const rank = new Map(state.ranked.map((r, i) => [r.jobId, i]))
  return [...state.jobs].sort((a, b) => {
    const sa = state.judged[a.id]?.score ?? -1
    const sb = state.judged[b.id]?.score ?? -1
    return sb - sa || (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0)
  })
}
