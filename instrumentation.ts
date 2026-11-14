export async function register() {
  // Next also calls this in the edge runtime, where the database driver cannot load.
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const { migrate } = await import("@/lib/db/migrate")
  await migrate()
  // Facts stored before the map existed, or by an older version of its term list, are mapped before any reply.
  const { refreshMap } = await import("@/lib/knowledge/map")
  await refreshMap().catch((error) => console.error("The profile map was not built:", error))
  // Compose starts the same image twice. The copy told it is the worker runs the schedule, so restarting the app
  // never interrupts the daily search, and the two never run it at once. This is a deployment switch, not a
  // setting, which is why it is read here and not from the database.
  if (process.env.ROLE === "worker") {
    const { startSchedule } = await import("@/lib/worker/schedule")
    startSchedule()
  }
}
