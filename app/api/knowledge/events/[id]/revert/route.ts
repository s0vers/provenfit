import { revertEvent, UserFacing } from "@/lib/knowledge"
import { errorMessage } from "@/lib/pipeline"

/** Undoes one change from the history, as long as nothing changed that fact since. */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const id = Number((await params).id)
  if (!Number.isSafeInteger(id))
    return Response.json({ error: "Not found" }, { status: 404 })
  try {
    return Response.json(await revertEvent(id))
  } catch (error) {
    return Response.json(
      { error: errorMessage(error) },
      { status: error instanceof UserFacing ? error.status : 502 }
    )
  }
}
