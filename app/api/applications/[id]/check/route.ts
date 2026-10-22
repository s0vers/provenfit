import { checkClaims } from "@/lib/claims"
import { errorResponse } from "@/lib/pipeline"
import { currentKnowledgeBase } from "@/lib/knowledge"
import { StaleApplication, store } from "@/lib/store"

export const maxDuration = 120

/** Re-runs the claim check, typically after you edit the letter. */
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
    const claimCheck = await checkClaims(
      kb,
      application.docs,
      application.runId
    )
    // A check belongs to the documents it read; an edit made meanwhile runs its own.
    const checked = await store.updateApplication(id, (latest) => {
      if (JSON.stringify(latest.docs) !== JSON.stringify(application.docs))
        throw new StaleApplication()
      return { ...latest, claimCheck }
    })
    return Response.json(checked)
  } catch (error) {
    return errorResponse(error)
  }
}
