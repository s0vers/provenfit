export async function register() {
  // Next also calls this in the edge runtime, where the database driver cannot load.
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const { migrate } = await import("@/lib/db/migrate")
  await migrate()
}
