import { startUpload } from "@/lib/knowledge"
import { acceptedDocumentTypes, fileType } from "@/lib/rag/ingest"

const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024

/**
 * Multipart with a `document`: notes, an exported knowledge base, or a past search log. Starts a task that splits
 * it into facts, and answers with its id. A second upload while one runs gets the live task's id.
 */
export async function POST(request: Request) {
  const file = (await request.formData().catch(() => null))?.get("document")
  if (!(file instanceof File))
    return Response.json({ error: "Attach a document." }, { status: 400 })
  const mimeType = fileType(file)
  if (
    !acceptedDocumentTypes.includes(
      mimeType as (typeof acceptedDocumentTypes)[number]
    )
  ) {
    return Response.json(
      { error: "Upload a PDF, Markdown, JSON, or plain-text file." },
      { status: 400 }
    )
  }
  if (file.size > MAX_DOCUMENT_BYTES)
    return Response.json(
      { error: "Keep documents under 4 MB." },
      { status: 400 }
    )
  const started = await startUpload(
    "document",
    { bytes: new Uint8Array(await file.arrayBuffer()), mimeType },
    file.name
  )
  return "conflict" in started
    ? Response.json({ taskId: started.conflict }, { status: 409 })
    : Response.json({ taskId: started.taskId }, { status: 202 })
}
