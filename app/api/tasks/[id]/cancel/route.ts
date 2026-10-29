import { cancelTask } from "@/lib/tasks"

/** The cancelled event follows on the task's stream; a task that finished first keeps its own ending. */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const status = await cancelTask(id)
  if (!status) return Response.json({ error: "No such task." }, { status: 404 })
  return Response.json({ status }, { status: 202 })
}
