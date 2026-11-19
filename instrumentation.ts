export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const { migrate } = await import("@/lib/db/migrate")
  await migrate()
  const { refreshMap } = await import("@/lib/knowledge/map")
  await refreshMap()
  if (process.env.ROLE === "worker") {
    const { startSchedule } = await import("@/lib/worker/schedule")
    startSchedule()
  }
}
