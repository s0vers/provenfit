import { scoreResume } from "@/lib/ats"
import { currentKnowledgeBase } from "@/lib/knowledge"
import { errorResponse } from "@/lib/pipeline"
import { StaleApplication, store } from "@/lib/store"

export const maxDuration = 120

/** Scores the resume PDF against the posting's keywords: for an application without a score, or to rescore. */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  try {
    const [application, kb] = await Promise.all([
      store.application(id),
      currentKnowledgeBase(),
    ])
    if (!application || !kb)
      return Response.json({ error: "Application not found." }, { status: 404 })
    const ats = await scoreResume(kb, application)
    // A score belongs to the resume it read; one edited meanwhile gets its own score from that edit.
    const scored = await store.updateApplication(id, (latest) => {
      if (
        JSON.stringify(latest.docs.resume) !==
        JSON.stringify(application.docs.resume)
      )
        throw new StaleApplication()
      return { ...latest, ats }
    })
    return Response.json(scored)
  } catch (error) {
    return errorResponse(error)
  }
}
