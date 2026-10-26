import type {
  JobPosting,
  JobVerdict,
  Judgement,
  PipelineEvent,
  RankedJob,
  Run,
  SearchCriteria,
  SourceResult,
  StageId,
} from "@/lib/domain"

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
  verdicts: Record<string, JobVerdict>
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
  verdicts: {},
}

export type RunAction =
  | PipelineEvent
  | { type: "start"; criteria: SearchCriteria }
  | { type: "application-added"; jobId: string; applicationId: string }
  | { type: "verdict"; jobId: string; verdict: JobVerdict | null }
  | WriteFailed

/** Writing an application failed after its posting was judged; the UI reads failures[jobId]. */
export type WriteFailed = {
  type: "write-failed"
  jobId: string
  message: string
}

export function runReducer(state: RunState, action: RunAction): RunState {
  switch (action.type) {
    case "start":
      return { ...idleState, status: "running", criteria: action.criteria }
    case "run":
      return { ...state, runId: action.runId }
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
      return { ...state, ranked: action.ranked }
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
      if (action.verdict) verdicts[action.jobId] = action.verdict
      else delete verdicts[action.jobId]
      return { ...state, verdicts }
    }
    case "done":
      return { ...state, status: "done", judging: [] }
    case "error":
      return { ...state, status: "error", error: action.message, judging: [] }
  }
}

/** Rebuilds the view state of a stored run. A run still marked running shows as running, not finished. */
export function stateFromRun(
  run: Run,
  verdicts: Record<string, JobVerdict> = {}
): RunState {
  const judgedCount = Object.keys(run.judged).length
  const written = Object.keys(run.applications).length
  const done = (detail: string): StageState => ({ status: "done", detail })
  return {
    ...idleState,
    status:
      run.status === "failed"
        ? "error"
        : run.status === "running"
          ? "running"
          : "done",
    runId: run.id,
    criteria: run.criteria,
    error: run.error ?? null,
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
