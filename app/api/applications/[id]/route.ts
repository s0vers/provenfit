import { ApplicationPatchSchema, type Application } from "@/lib/domain"
import { moveApplication } from "@/lib/knowledge"
import { errorResponse } from "@/lib/pipeline"
import { store } from "@/lib/store"

/** The application as saved, for a page waiting on a resume edit another request is making. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const application = await store.application((await params).id)
  return application
    ? Response.json(application)
    : Response.json({ error: "Application not found." }, { status: 404 })
}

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

  const data = patch.data
  if ("status" in data)
    return moveApplication(id, data.status).then(
      (saved) => Response.json(saved),
      errorResponse
    )

  const now = new Date().toISOString()
  // Applied to the latest saved copy, so a resume edit that finishes meanwhile and this change both survive.
  const change = (latest: Application): Application => {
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
    return Response.json(await store.updateApplication(id, change))
  } catch (error) {
    return errorResponse(error)
  }
}
