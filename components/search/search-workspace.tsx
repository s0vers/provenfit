"use client"

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"

import { DailySearchCard } from "@/components/search/daily-search-card"
import { MatchList } from "@/components/search/match-list"
import { MatchSheet } from "@/components/search/match-sheet"
import { PipelineProgress } from "@/components/search/pipeline-progress"
import { RunTrace } from "@/components/search/run-trace"
import { SearchBar, type RecentRun } from "@/components/search/search-bar"
import { TaskProgress } from "@/components/task-progress"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { toast } from "@/components/ui/toast"
import { useTask } from "@/hooks/use-task"
import type { DailySearchView } from "@/lib/daily-search"
import {
  sourceIds,
  sourceInfo,
  type JobMark,
  type JobVerdict,
  type Judgement,
  type Run,
  type SearchCriteria,
} from "@/lib/domain"
import { homeFrom } from "@/lib/eligibility"
import {
  idleState,
  orderedJobs,
  runFromTask,
  runReducer,
  searchReducer,
  stateFromRun,
  type RunAction,
} from "@/lib/run-state"
import type { KnowledgeBaseView } from "@/lib/views"

export function SearchWorkspace({
  kb,
  initialRun,
  initialVerdicts,
  live,
  recentRuns,
  remembered: initialRemembered,
  autoQuery,
  planTitles,
  daily,
  webSearch,
}: {
  kb: KnowledgeBaseView
  daily: DailySearchView | null
  initialRun: Run | null
  initialVerdicts: Record<string, JobMark>
  /** The search running now, which this page follows from its first event. */
  live: { id: string; criteria: SearchCriteria } | null
  recentRuns: RecentRun[]
  remembered: number
  /** A search started on the Overview, possibly with no focus: it runs as soon as the page opens. */
  autoQuery?: string
  /** What an empty search looks for. */
  planTitles: string[]
  /** Whether the configured model provider can search the web. */
  webSearch: boolean
}) {
  const [taskId, setTaskId] = useState(live?.id ?? null)
  const task = useTask(taskId, { reduce: searchReducer, initial: idleState })
  const [startError, setStartError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  // What this page changed itself, such as a verdict or a written application, on top of the run.
  const [local, setLocal] = useState<RunAction[]>([])
  const dispatch = (action: RunAction) => setLocal((all) => [...all, action])
  const finished = useMemo(
    () => (initialRun ? stateFromRun(initialRun, initialVerdicts) : idleState),
    [initialRun, initialVerdicts]
  )
  const state = local.reduce(
    runReducer,
    taskId
      ? runFromTask(task)
      : startError
        ? { ...idleState, status: "error", error: startError }
        : finished
  )
  const [remembered, setRemembered] = useState(initialRemembered)
  const [openJobId, setOpenJobId] = useState<string | null>(null)
  const chunks = useMemo(
    () => new Map(kb.chunks.map((c) => [c.id, c])),
    [kb.chunks]
  )
  const jobs = orderedJobs(state)
  const openJob = jobs.find((j) => j.id === openJobId) ?? null
  const started = useRef(false)
  const router = useRouter()
  const [dailyOn, setDailyOn] = useState(daily?.enabled ?? false)

  const liveRunId = taskId ? task.state.runId : null
  useEffect(() => {
    if (liveRunId)
      window.history.replaceState(null, "", `/search?run=${liveRunId}`)
  }, [liveRunId])

  async function saveDaily(enabled: boolean, criteria: SearchCriteria) {
    const previous = dailyOn
    setDailyOn(enabled)
    try {
      const response = await fetch("/api/daily-search", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, criteria }),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
    } catch {
      setDailyOn(previous)
      return toast.add({
        title: "Could not save the daily search",
        type: "error",
      })
    }
    if (enabled !== previous)
      toast.add({
        title: enabled ? "Daily search on" : "Daily search off",
        description: enabled ? criteria.query || undefined : undefined,
        type: "success",
      })
    router.refresh()
  }

  const shown = live?.criteria ?? initialRun?.criteria
  const defaults: SearchCriteria = shown
    ? {
        ...shown,
        // Showing seen jobs is for one search; carried over, every later search brings the same jobs back.
        includeSeen: false,
        onlyEligible: shown.onlyEligible ?? true,
      }
    : daily?.criteria && autoQuery === undefined
      ? daily.criteria
      : {
          includeSeen: false,
          onlyEligible: true,
          query: autoQuery ?? "",
          location: "",
          remoteOnly: kb.preferences.remoteOnly,
          minScore: 70,
          sources: sourceIds.filter(
            (s) =>
              (webSearch || s !== "web") &&
              (!sourceInfo[s].country ||
                sourceInfo[s].country ===
                  homeFrom(kb.profile, kb.preferences)?.country)
          ),
        }

  async function forget() {
    try {
      const response = await fetch("/api/memory", { method: "DELETE" })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
    } catch {
      return toast.add({ title: "Could not clear the memory", type: "error" })
    }
    setRemembered(0)
    toast.add({ title: "Seen jobs forgotten", type: "success" })
  }

  async function mark(jobId: string, verdict: JobVerdict | null, note = "") {
    const previous = state.verdicts[jobId] ?? null
    dispatch({ type: "verdict", jobId, mark: verdict && { verdict, note } })
    try {
      const response = await fetch(
        `/api/jobs/${encodeURIComponent(jobId)}/verdict`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ verdict, note }),
        }
      )
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
    } catch {
      dispatch({ type: "verdict", jobId, mark: previous })
      toast.add({ title: "Could not save that", type: "error" })
    }
  }

  // The review each posting's Review button started, by job id; each is followed until it ends.
  const [reviews, setReviews] = useState<Record<string, string>>({})

  /** Starts a review of one listed posting, or follows the one already reviewing it: the server answers 409 with its id. */
  async function review(jobId: string) {
    if (!state.runId) return
    dispatch({ type: "judging", jobId })
    try {
      const response = await fetch(
        `/api/runs/${encodeURIComponent(state.runId)}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId }),
        }
      )
      const data = await response.json().catch(() => ({}))
      if (data.error || typeof data.taskId !== "string")
        throw new Error(data.error ?? `HTTP ${response.status}`)
      setReviews((all) => ({ ...all, [jobId]: data.taskId }))
    } catch (error) {
      dispatch({
        type: "judge-failed",
        jobId,
        message: (error as Error).message,
      })
      toast.add({
        title: "Could not review that posting",
        description: (error as Error).message,
        type: "error",
      })
    }
  }

  /** Starts a search, or follows the one already running: the server answers 409 with its id. */
  async function start(criteria: SearchCriteria) {
    setStarting(true)
    try {
      const response = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(criteria),
      })
      const data = await response.json().catch(() => ({}))
      if (typeof data.taskId !== "string")
        throw new Error(
          data.error ?? `Search failed with HTTP ${response.status}`
        )
      setLocal([])
      setReviews({})
      setStartError(null)
      setTaskId(data.taskId)
    } catch (error) {
      setTaskId(null)
      setStartError((error as Error).message)
    } finally {
      setStarting(false)
    }
  }

  // The ref keeps React's development double-mount from starting two paid runs.
  useEffect(() => {
    if (autoQuery === undefined || initialRun || live || started.current) return
    started.current = true
    void start(defaults)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (initialRun?.trigger === "scheduled" && !initialRun.openedAt)
      void fetch(`/api/runs/${initialRun.id}/opened`, { method: "POST" })
  }, [initialRun])

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <SearchBar
        defaults={defaults}
        running={starting || state.status === "running"}
        onSubmit={start}
        recentRuns={recentRuns}
        activeRunId={state.runId}
        remembered={remembered}
        onForget={forget}
        daily={dailyOn}
        onDailyChange={saveDaily}
        webSearch={webSearch}
        planTitles={planTitles}
      />
      {daily && state.status !== "running" && (
        <DailySearchCard daily={daily} activeRunId={state.runId} />
      )}
      {taskId && <TaskProgress task={task} />}
      {state.status !== "idle" && <PipelineProgress state={state} />}
      {!taskId && state.error && (
        <Alert variant="destructive">
          <AlertTitle>The search stopped</AlertTitle>
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      <MatchList
        state={state}
        jobs={jobs}
        onOpen={setOpenJobId}
        onMark={mark}
        onReview={review}
      />
      {Object.entries(reviews).map(([jobId, id]) => (
        <ReviewTask key={id} taskId={id} jobId={jobId} onEnd={dispatch} />
      ))}
      {state.runId && state.status !== "running" && (
        <RunTrace runId={state.runId} refreshKey={state.status} />
      )}
      <MatchSheet
        job={openJob}
        state={state}
        chunks={chunks}
        onClose={() => setOpenJobId(null)}
        onMark={mark}
        onWritten={(jobId, applicationId) =>
          dispatch({ type: "application-added", jobId, applicationId })
        }
      />
    </div>
  )
}

/** Follows one posting's review to its end, then hands the result to the list. */
function ReviewTask({
  taskId,
  jobId,
  onEnd,
}: {
  taskId: string
  jobId: string
  onEnd: (action: RunAction) => void
}) {
  const task = useTask(taskId)
  const ended = useEffectEvent(() => {
    const judgement = (task.result as { judgement?: Judgement } | null)
      ?.judgement
    if (task.status === "done" && judgement)
      onEnd({ type: "judged", jobId, judgement })
    else
      onEnd({
        type: "judge-failed",
        jobId,
        message: task.error ?? "The review stopped.",
      })
  })
  useEffect(() => {
    if (task.status !== "running" && task.status !== "idle") ended()
  }, [task.status])
  return null
}
