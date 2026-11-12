/** What the search page opens on: the search running now, a stored run, or a new search. */
export type PageRun =
  { show: "live" } | { show: "run"; runId: string } | { show: "new" }

/**
 * The running search shows unless the page asks for another run. A run asked for by id comes next; a search
 * started from the Overview (`q`) starts fresh; otherwise the newest run shows, the daily one included, so the
 * page is never empty while a run exists.
 */
export function pageRun({
  asked,
  q,
  live,
  liveRunId,
  latestRunId,
}: {
  asked?: string
  q?: string
  live: boolean
  liveRunId?: string | null
  latestRunId?: string | null
}): PageRun {
  if (live && (!asked || liveRunId === asked)) return { show: "live" }
  if (asked) return { show: "run", runId: asked }
  if (q !== undefined || !latestRunId) return { show: "new" }
  return { show: "run", runId: latestRunId }
}

/** Where a new search looks first: the first place in the preferences, skipping notes such as "Remote" that name none. */
export const defaultLocation = (locations: string[]) =>
  locations
    .map((l) => l.replace(/\(.*?\)/g, "").trim())
    .find((l) => l && !/remote|international|anywhere|worldwide/i.test(l)) ?? ""
