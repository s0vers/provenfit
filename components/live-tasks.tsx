import { connection } from "next/server"

import { LiveTaskList } from "@/components/live-task-list"
import { liveTasks } from "@/lib/tasks/follow"

/** The sidebar's running tasks as of this request, so the first paint lists them before the client polls. */
export async function LiveTasks() {
  await connection()
  // The shell renders on every page, including the setup check a missing database leads to.
  const tasks = await liveTasks().catch((error: Error) => {
    console.warn(`Could not list running tasks: ${error.message}`)
    return []
  })
  return <LiveTaskList initial={tasks} />
}
