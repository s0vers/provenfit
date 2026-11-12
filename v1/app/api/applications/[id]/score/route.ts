import { startScore, taskResponse } from "@/lib/application-tasks"
import { store } from "@/lib/store"

/** Starts a score task that reviews the fit again; the page follows it at /api/tasks/:id/events. */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  if (!(await store.application(id)))
    return Response.json({ error: "Application not found." }, { status: 404 })
  return taskResponse(await startScore(id))
}
