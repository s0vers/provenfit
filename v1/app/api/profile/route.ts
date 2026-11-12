import { PreferencesSchema } from "@/lib/domain"
import { savePreferences, startUpload, UserFacing } from "@/lib/knowledge"
import { acceptedResumeTypes, fileType } from "@/lib/rag/ingest"
import { errorMessage } from "@/lib/pipeline"
import { store } from "@/lib/store"
import { toView } from "@/lib/views"

const MAX_RESUME_BYTES = 8 * 1024 * 1024

export async function GET() {
  const kb = await store.knowledgeBase()
  return Response.json(kb ? toView(kb) : null)
}

/**
 * Multipart with a `resume` file. Starts a task that merges it into what is known, and answers with its id;
 * nothing the resume omits is removed. A second upload while one runs gets the live task's id.
 */
export async function POST(request: Request) {
  const file = (await request.formData().catch(() => null))?.get("resume")
  if (!(file instanceof File))
    return Response.json({ error: "Attach a resume." }, { status: 400 })
  const mimeType = fileType(file)
  if (
    !acceptedResumeTypes.includes(
      mimeType as (typeof acceptedResumeTypes)[number]
    )
  ) {
    return Response.json(
      { error: "Upload a PDF, Markdown, or plain-text resume." },
      { status: 400 }
    )
  }
  if (file.size > MAX_RESUME_BYTES)
    return Response.json(
      { error: "Keep the resume under 8 MB." },
      { status: 400 }
    )
  const started = await startUpload(
    "resume",
    { bytes: new Uint8Array(await file.arrayBuffer()), mimeType },
    file.name
  )
  return "conflict" in started
    ? Response.json({ taskId: started.conflict }, { status: 409 })
    : Response.json({ taskId: started.taskId }, { status: 202 })
}

/** JSON preferences. Rewrites only the preference and about-me facts. */
export async function PUT(request: Request) {
  const preferences = PreferencesSchema.safeParse(
    await request.json().catch(() => null)
  )
  if (!preferences.success)
    return Response.json(
      { error: "Some preference fields are invalid." },
      { status: 400 }
    )
  try {
    const summary = await savePreferences(preferences.data)
    return Response.json({
      kb: toView((await store.knowledgeBase())!),
      summary,
    })
  } catch (error) {
    return Response.json(
      { error: errorMessage(error) },
      { status: error instanceof UserFacing ? error.status : 502 }
    )
  }
}
