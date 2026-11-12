import { readTask } from "@/lib/tasks"
import { taskEvents } from "@/lib/tasks/follow"

/** Streams the task's events after ?after=<seq> as NDJSON. Closing the request closes the reader, never the task. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const after = Number(new URL(request.url).searchParams.get("after") ?? 0)
  if (!Number.isInteger(after) || after < 0)
    return Response.json(
      { error: "after must be a seq: 0 or more." },
      { status: 400 }
    )
  if (!(await readTask(id)))
    return Response.json({ error: "No such task." }, { status: 404 })
  return new Response(taskEvents(id, after, request.signal), {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  })
}
