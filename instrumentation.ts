export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const { migrateWhenReady } = await import("@/lib/db/migrate")
  try {
    await migrateWhenReady()
  } catch (error) {
    console.error(
      "Provenfit could not prepare its database, so it stops for Compose to start it again:",
      error,
    )
    process.exit(1)
    return
  }
  const { groupJobs } = await import("@/lib/jobs/group")
  groupJobs().catch((error) => console.error("Grouping jobs:", error))
  const { refreshMap } = await import("@/lib/knowledge/map")
  await refreshMap()
  const { loadEmbedder } = await import("@/lib/knowledge/embed")
  loadEmbedder().catch((error) => console.error("Embedding model:", error))
  if (process.env.ROLE === "worker") {
    const { startSchedule } = await import("@/lib/worker/schedule")
    startSchedule()
  }
}
