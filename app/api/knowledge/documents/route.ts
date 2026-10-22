import { ingestDocument } from "@/lib/knowledge"
import { acceptedDocumentTypes, fileType } from "@/lib/rag/ingest"
import { errorMessage } from "@/lib/pipeline"
import { store } from "@/lib/store"
import { toView } from "@/lib/views"

export const maxDuration = 300

const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024

/** Multipart with a `document`: notes, an exported knowledge base, or a past search log, split into facts. */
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
  try {
    const summary = await ingestDocument(
      { bytes: new Uint8Array(await file.arrayBuffer()), mimeType },
      file.name
    )
    const kb = await store.knowledgeBase()
    return Response.json({ kb: kb && toView(kb), summary })
  } catch (error) {
    return Response.json({ error: errorMessage(error) }, { status: 502 })
  }
}
