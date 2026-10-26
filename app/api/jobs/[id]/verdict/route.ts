import { JobVerdictSchema } from "@/lib/domain"
import { moveApplication } from "@/lib/knowledge"
import { store } from "@/lib/store"

/** Marks a posting applied, ignored, or not a fit, or takes the mark back with a null verdict. */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const body = JobVerdictSchema.safeParse(
    await request.json().catch(() => null)
  )
  if (!body.success)
    return Response.json({ error: "That mark is not valid." }, { status: 400 })
  const saved = await store.setVerdict(id, body.data.verdict, body.data.note)
  if (!saved) return Response.json({ error: "Job not found." }, { status: 404 })

  // Saying you applied moves its application out of draft; a later status, such as interviewing, is left alone.
  if (saved.verdict === "applied" && saved.applicationId) {
    const application = await store.application(saved.applicationId)
    if (application && (application.status ?? "draft") === "draft")
      await moveApplication(application.id, "applied").catch((error) =>
        console.error(
          `Marked job ${id} applied, but not its application: ${(error as Error).message}`
        )
      )
  }
  return Response.json({ verdict: saved.verdict, note: saved.note })
}
