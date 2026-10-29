import { readTask } from "@/lib/tasks"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const task = await readTask(id)
  if (!task) return Response.json({ error: "No such task." }, { status: 404 })
  return Response.json(task)
}
