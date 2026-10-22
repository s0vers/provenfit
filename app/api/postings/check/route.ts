import { z } from "zod"

import { recheckPosting } from "@/lib/jobs/liveness"

const Body = z.object({ jobId: z.string().min(1) })

/** Whether a stored posting's link still leads to an open job. Only stored postings are fetched. */
export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!body.success)
    return Response.json({ error: "Pass a job id." }, { status: 400 })
  const check = await recheckPosting(body.data.jobId)
  return check
    ? Response.json(check)
    : Response.json({ error: "That posting is not stored." }, { status: 404 })
}
