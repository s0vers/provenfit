"use client"

import { useEffect, useMemo, useReducer, useRef, useState } from "react"
import { useRouter } from "next/navigation"

import { DailySearchCard } from "@/components/search/daily-search-card"
import { MatchList } from "@/components/search/match-list"
import { MatchSheet } from "@/components/search/match-sheet"
import { PipelineProgress } from "@/components/search/pipeline-progress"
import { RunTrace } from "@/components/search/run-trace"
import { SearchBar, type RecentRun } from "@/components/search/search-bar"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { toast } from "@/components/ui/toast"
import type { DailySearchView } from "@/lib/daily-search"
import {
  sourceIds,
  type JobMark,
  type JobVerdict,
  type PipelineEvent,
  type Run,
  type SearchCriteria,
} from "@/lib/domain"
import { readNdjson } from "@/lib/ndjson"
import {
  idleState,
  orderedJobs,
  runReducer,
  stateFromRun,
} from "@/lib/run-state"
import type { KnowledgeBaseView } from "@/lib/views"

export function SearchWorkspace({
  kb,
  initialRun,
  initialVerdicts,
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
  recentRuns: RecentRun[]
  remembered: number
  /** A search started on the Overview, possibly with no focus: it runs as soon as the page opens. */
  autoQuery?: string
  /** What an empty search looks for. */
  planTitles: string[]
  /** Whether the configured model provider can search the web. */
  webSearch: boolean
}) {
  const [state, dispatch] = useReducer(runReducer, initialRun, (run) =>
    run ? stateFromRun(run, initialVerdicts) : idleState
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

  const unmount = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    unmount.current = controller
    return () => controller.abort()
  }, [])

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
    // A refresh remounts the workspace and freezes a live run; the next idle refresh picks the change up.
    if (state.status !== "running") router.refresh()
  }

  const defaults: SearchCriteria = initialRun
    ? {
        ...initialRun.criteria,
        // Showing seen jobs is for one search; carried over, every later search brings the same jobs back.
        includeSeen: false,
        onlyEligible: initialRun.criteria.onlyEligible ?? true,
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
          maxJudged: 6,
          maxGenerated: 2,
          sources: sourceIds.filter((s) => webSearch || s !== "web"),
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

  async function start(criteria: SearchCriteria) {
    dispatch({ type: "start", criteria })
    try {
      const response = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(criteria),
        signal: unmount.current?.signal,
      })
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}))
        throw new Error(
          data.error ?? `Search failed with HTTP ${response.status}`
        )
      }
      await readNdjson(
        response,
        (raw) => {
          const event = raw as PipelineEvent
          dispatch(event)
          if (event.type === "run")
            window.history.replaceState(null, "", `/search?run=${event.runId}`)
          if (event.type === "application")
            toast.add({ title: "Application written", type: "success" })
        },
        unmount.current?.signal
      )
    } catch (error) {
      if (unmount.current?.signal.aborted) return
      dispatch({ type: "error", message: (error as Error).message })
    }
  }

  // The ref keeps React's development double-mount from starting two paid runs.
  useEffect(() => {
    if (autoQuery === undefined || initialRun || started.current) return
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
        running={state.status === "running"}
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
      {state.status !== "idle" && <PipelineProgress state={state} />}
      {state.error && (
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
      />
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
