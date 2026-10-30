import { z } from "zod"

import { recheckPosting } from "@/lib/jobs/liveness"
import { store } from "@/lib/store"

const Body = z.object({ jobId: z.string().min(1) })

/**
 * Whether a stored posting's link still leads to an open job. Only stored postings are fetched. The match sheet
 * and the application page ask when a posting is opened, so the posting counts as seen.
 */
export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!body.success)
    return Response.json({ error: "Pass a job id." }, { status: 400 })
  const [check] = await Promise.all([
    recheckPosting(body.data.jobId),
    store.markSeen(body.data.jobId),
  ])
  return check
    ? Response.json(check)
    : Response.json({ error: "That posting is not stored." }, { status: 404 })
}
