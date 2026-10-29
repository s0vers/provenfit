import "server-only"

import type { DailySearch, Run, SearchCriteria } from "@/lib/domain"
import { startSearch } from "@/lib/pipeline"
import { store } from "@/lib/store"
import { readTask, untilSettled } from "@/lib/tasks"

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const CHECK_EVERY = 5 * MINUTE

/**
 * After a finished run, the next one is due the next day at the same local wall-clock time, rounded down to
 * the scheduler's five-minute grid, so the run time neither creeps earlier nor drifts later from day to day.
 * A failed run retries after an hour, and a run still marked running after an hour was cut off.
 */
function nextDue(daily: DailySearch | null, last: Run | null): Date | null {
  if (!daily?.enabled) return null
  if (!last) return new Date(0)
  const started = new Date(last.createdAt)
  if (last.status !== "done") return new Date(started.getTime() + HOUR)
  const due = new Date(started)
  due.setDate(due.getDate() + 1)
  due.setMinutes(Math.floor(due.getMinutes() / 5) * 5, 0, 0)
  return due
}

/** What the search page shows of the daily search, with times already formatted in the PC's own time zone. */
export type DailySearchView = {
  enabled: boolean
  query: string
  /** What a new search starts from while the daily search is on, so running it keeps what is repeated. */
  criteria: SearchCriteria | null
  /** When the next run may start, or null when it may start on the task's next wake. */
  nextAt: string | null
  last: {
    id: string
    at: string
    status: Run["status"]
    reviewed: number
    matches: number
    written: number
    unread: boolean
  } | null
}

// The server runs in the user's own time zone (TZ in .env under Docker); formatting here keeps hydration stable.
const timeFormat = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
})

export function dailySearchView(
  daily: DailySearch | null,
  last: Run | null,
  now = new Date()
): DailySearchView | null {
  if (!daily && !last) return null
  const due = nextDue(daily, last)
  const matches = last
    ? Object.values(last.judged).filter(
        (j) => j.score >= last.criteria.minScore
      ).length
    : 0
  return {
    enabled: daily?.enabled ?? false,
    query: (daily?.criteria.query ?? last?.criteria.query) || "your profile",
    criteria: daily?.enabled ? daily.criteria : null,
    nextAt: due && due > now ? timeFormat.format(due) : null,
    last: last && {
      id: last.id,
      at: timeFormat.format(new Date(last.createdAt)),
      status: last.status,
      reviewed: Object.keys(last.judged).length,
      matches,
      written: Object.keys(last.applications).length,
      unread: !last.openedAt && matches > 0,
    },
  }
}

/** What a notification says about one finished daily run. Only runs worth interrupting someone for have one. */
export type DailyNotice = {
  runId: string
  at: string
  title: string
  body: string
  path: string
}

const matchesOf = (run: Run) =>
  Object.values(run.judged).filter((j) => j.score >= run.criteria.minScore)
    .length

export function dailyNotice(run: Run): DailyNotice | null {
  const base = {
    runId: run.id,
    at: run.createdAt,
    path: `/search?run=${run.id}`,
  }
  if (run.status === "failed")
    return {
      ...base,
      title: "The daily search failed",
      body: run.error ?? "Open Provenfit to see why.",
    }
  const matches = matchesOf(run)
  if (run.status !== "done" || !matches) return null
  const written = Object.keys(run.applications).length
  return {
    ...base,
    title: `${matches} new ${matches === 1 ? "match" : "matches"} for ${run.criteria.query || "your profile"}`,
    body: written
      ? `${written} ${written === 1 ? "draft is" : "drafts are"} ready to read.`
      : "Open Provenfit to see them.",
  }
}

/**
 * Posts a notice to NOTIFY_URL in ntfy's format: the body as text, the title and click-through link as headers.
 * PROVENFIT_URL is the address the user opens Provenfit at, since the container cannot know its own published port.
 */
/** HTTP headers carry Latin-1 only; a title in any other script goes as an RFC 2047 encoded word. */
const headerText = (text: string) =>
  /[^\u0000-\u00ff]/.test(text)
    ? `=?UTF-8?B?${Buffer.from(text, "utf8").toString("base64")}?=`
    : text

async function pushNotice(notice: DailyNotice) {
  const url = process.env.NOTIFY_URL
  if (!url) return
  const link = `${process.env.PROVENFIT_URL ?? "http://localhost:7586"}${notice.path}`
  const response = await fetch(url, {
    method: "POST",
    body: notice.body,
    headers: {
      Title: headerText(notice.title),
      Click: link,
      Tags: "briefcase",
    },
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`NOTIFY_URL answered ${response.status}`)
}

type DailyOutcome =
  | { ran: false; reason: string }
  | {
      ran: true
      runId: string
      query: string
      status: Run["status"]
      /** How the scheduled run before this one ended, so a repeat failure is not announced again. */
      previousStatus?: Run["status"]
      error?: string
      reviewed: number
      matches: number
      written: number
    }

/** Runs the saved search to the end if it is due. Safe to call as often as the scheduler wakes. */
async function runDailySearch(now = new Date()): Promise<DailyOutcome> {
  const [daily, last] = await Promise.all([
    store.dailySearch(),
    store.lastScheduledRun(),
  ])
  const due = nextDue(daily, last)
  if (!daily || !due) return { ran: false, reason: "Daily search is off" }
  if (due > now)
    return { ran: false, reason: `Not due until ${due.toISOString()}` }

  const started = await startSearch(
    { ...daily.criteria, includeSeen: false },
    "scheduled"
  )
  if ("conflict" in started)
    return { ran: false, reason: "Another search is running" }
  await untilSettled(started.taskId)
  const [run, task] = await Promise.all([
    store.runOfTask(started.taskId),
    readTask(started.taskId),
  ])
  const error = task?.error ?? undefined
  if (!run) return { ran: false, reason: error ?? "The search did not start" }
  const scores = Object.values(run.judged).map((j) => j.score)
  return {
    ran: true,
    runId: run.id,
    query: run.criteria.query,
    status: run.status,
    previousStatus: last?.status,
    error: run.error ?? error,
    reviewed: scores.length,
    matches: scores.filter((s) => s >= run.criteria.minScore).length,
    written: Object.keys(run.applications).length,
  }
}

/**
 * Checks once a minute after the server starts and then every five minutes, for as long as it runs. One process owns
 * the schedule, and a check is skipped while the previous one is still searching.
 */
export function scheduleDailySearch() {
  let busy = false
  const check = async () => {
    if (busy) return
    busy = true
    try {
      const outcome = await runDailySearch()
      if (outcome.ran) {
        const {
          runId,
          query,
          status,
          previousStatus,
          error,
          reviewed,
          matches,
          written,
        } = outcome
        console.log(
          `Daily search ${status} ${runId} "${query}": ${reviewed} reviewed, ${matches} at or above the threshold, ${written} written${error ? `; ${error}` : ""}`
        )
        const run = await store.run(runId)
        // A failure that repeats the previous run's is already known; one notification per outage is enough.
        const repeatFailure = status === "failed" && previousStatus === "failed"
        const notice = run && !repeatFailure && dailyNotice(run)
        if (notice)
          await pushNotice(notice).catch((e) =>
            console.error(
              `Could not send the notification: ${(e as Error).message}`
            )
          )
      }
    } catch (error) {
      console.error(
        `Daily search failed: ${error instanceof Error ? error.message : String(error)}`
      )
    } finally {
      busy = false
    }
  }
  setTimeout(check, 60 * 1000).unref()
  setInterval(check, CHECK_EVERY).unref()
}
