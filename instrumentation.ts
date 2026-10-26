export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const [{ scheduleDailySearch }, { embed }, { scheduleBoardRefresh }] =
    await Promise.all([
      import("@/lib/daily-search"),
      import("@/lib/embeddings"),
      import("@/lib/jobs/ats"),
    ])
  scheduleDailySearch()
  scheduleBoardRefresh()
  // The embedding model downloads on first use, about 130 MB. Fetching it at startup keeps that wait off the first upload.
  embed(["warm up"], "RETRIEVAL_QUERY").catch((error) =>
    console.warn(
      `Could not load the embedding model yet: ${(error as Error).message}`
    )
  )
}
