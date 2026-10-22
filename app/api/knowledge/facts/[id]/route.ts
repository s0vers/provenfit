import { z } from "zod"

import { setFactStatus, UserFacing } from "@/lib/knowledge"
import { errorMessage } from "@/lib/pipeline"

/** Confirms or retires one fact by hand. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const body = z
    .object({ status: z.enum(["confirmed", "retired"]) })
    .safeParse(await request.json().catch(() => null))
  if (!body.success)
    return Response.json(
      { error: "Send a status of confirmed or retired." },
      { status: 400 }
    )
  try {
    return Response.json(await setFactStatus(id, body.data.status))
  } catch (error) {
    return Response.json(
      { error: errorMessage(error) },
      { status: error instanceof UserFacing ? error.status : 502 }
    )
  }
}
