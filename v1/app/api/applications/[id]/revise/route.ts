import { startRevise, startUndo, taskResponse } from "@/lib/application-tasks"
import { ResumeEditSchema } from "@/lib/domain"
import { store } from "@/lib/store"

type Params = { params: Promise<{ id: string }> }

const notFound = () =>
  Response.json({ error: "Application not found." }, { status: 404 })

/** Starts a revise task: your instruction, or `{ improve: true }` for the ATS pass. The page follows it at /api/tasks/:id/events. */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params
  const body = ResumeEditSchema.safeParse(
    await request.json().catch(() => null)
  )
  if (!body.success)
    return Response.json(
      { error: "Say what to change, in 3 to 1000 characters." },
      { status: 400 }
    )
  if (!(await store.application(id))) return notFound()
  return taskResponse(await startRevise(id, body.data))
}

/** Starts an undo task for the last AI edit. During an edit it answers 409 with that edit's task, as a second Improve does. */
export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params
  if (!(await store.application(id))) return notFound()
  return taskResponse(await startUndo(id))
}
