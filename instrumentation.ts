export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const [
    { scheduleDailySearch },
    { embed },
    { scheduleBoardRefresh },
    { failOrphans, pruneTaskEvents, repairLegacyRuns },
  ] = await Promise.all([
    import("@/lib/daily-search"),
    import("@/lib/embeddings"),
    import("@/lib/jobs/ats"),
    import("@/lib/tasks"),
  ])
  // Tasks the last process left running. A task it beat less than 45 s before dying is not stale yet, so the
  // check runs once more a minute later, still before the daily scheduler's first check.
  const recover = () =>
    failOrphans().catch((error) =>
      console.warn(
        `Could not check for orphaned tasks: ${(error as Error).message}`
      )
    )
  void recover()
  setTimeout(recover, 60_000).unref()
  repairLegacyRuns().catch((error) =>
    console.warn(
      `Could not repair runs left running: ${(error as Error).message}`
    )
  )
  pruneTaskEvents().catch((error) =>
    console.warn(`Could not prune old task events: ${(error as Error).message}`)
  )
  scheduleDailySearch()
  scheduleBoardRefresh()
  // The embedding model downloads on first use, about 130 MB. Fetching it at startup keeps that wait off the first upload.
  embed(["warm up"], "RETRIEVAL_QUERY").catch((error) =>
    console.warn(
      `Could not load the embedding model yet: ${(error as Error).message}`
    )
  )
}
