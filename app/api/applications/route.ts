import { z } from "zod"

import { taskResponse } from "@/lib/application-tasks"
import { startWrite } from "@/lib/pipeline"
import { store } from "@/lib/store"
import { liveTask } from "@/lib/tasks"

const Body = z.object({ runId: z.string().min(1), jobId: z.string().min(1) })

/** Starts a write task for a posting below the automatic threshold; the page follows it at /api/tasks/:id/events. */
export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!body.success)
    return Response.json({ error: "Missing run or job." }, { status: 400 })
  const run = await store.run(body.data.runId)
  const job = run?.jobs.find((j) => j.id === body.data.jobId)
  if (!run || !job)
    return Response.json(
      { error: "That posting is no longer available." },
      { status: 404 }
    )
  // The search saves its whole run as it goes, which would erase an application written in the meantime.
  if (run.status === "running")
    return Response.json(
      {
        error: "That search is still running. Try again when it finishes.",
        taskId: (await liveTask("search"))?.id ?? null,
      },
      { status: 409 }
    )
  return taskResponse(await startWrite(run, job))
}
