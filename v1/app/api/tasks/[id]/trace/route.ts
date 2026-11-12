import { readTask } from "@/lib/tasks"
import { trace } from "@/lib/trace"

/** What one task's model calls cost, grouped by step and model, in the run trace's shape. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  if (!(await readTask(id)))
    return Response.json({ error: "No such task." }, { status: 404 })
  return Response.json(await trace({ taskId: id }))
}
