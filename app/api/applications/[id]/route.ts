import { ApplicationPatchSchema, type Application } from "@/lib/domain"
import { recordApplication } from "@/lib/knowledge"
import { errorResponse } from "@/lib/pipeline"
import { store } from "@/lib/store"

/** Moves an application through its status, archives or restores it, or saves your edits to the cover letter. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const patch = ApplicationPatchSchema.safeParse(
    await request.json().catch(() => null)
  )
  if (!patch.success)
    return Response.json(
      { error: "That change is not valid." },
      { status: 400 }
    )
  const application = await store.application(id)
  if (!application)
    return Response.json({ error: "Application not found." }, { status: 404 })

  const now = new Date().toISOString()
  const data = patch.data
  // Applied to the latest saved copy, so a resume edit that finishes meanwhile and this change both survive.
  const change = (latest: Application): Application => {
    if ("status" in data)
      return { ...latest, status: data.status, statusChangedAt: now }
    if ("archived" in data)
      return { ...latest, archivedAt: data.archived ? now : undefined }
    const { greeting, paragraphs, closing } = data.coverLetter
    const previous = latest.docs.coverLetter.paragraphs
    return {
      ...latest,
      editedAt: now,
      docs: {
        ...latest.docs,
        coverLetter: {
          greeting,
          closing,
          // Citations follow a paragraph's position; a paragraph you add has none.
          paragraphs: paragraphs.map((text, i) => ({
            text,
            citations: previous[i]?.citations ?? [],
          })),
        },
      },
    }
  }
  try {
    const saved = await store.updateApplication(id, change)
    // Only a saved status becomes an application-history fact, so a refused save leaves no stray fact.
    if ("status" in patch.data)
      await recordApplication(saved).catch((error) =>
        console.error(
          `Saved the status of application ${id}, but not its history fact: ${(error as Error).message}`
        )
      )
    return Response.json(saved)
  } catch (error) {
    return errorResponse(error)
  }
}
