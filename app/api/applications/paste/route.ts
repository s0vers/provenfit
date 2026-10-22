import type { PastedJob } from "@/lib/jobs/pasted"
import { tailorPastedJob } from "@/lib/pipeline"
import { acceptedResumeTypes, fileType } from "@/lib/rag/ingest"

export const maxDuration = 300

const MAX_FILE_BYTES = 4 * 1024 * 1024

const bad = (error: string) => Response.json({ error }, { status: 400 })

/** Multipart with exactly one of `url`, `text`, or a `document` file. Streams paste events as newline-delimited JSON. */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null)
  if (!form) return bad("Send a link, the posting's text, or a file.")
  const url = form.get("url")
  const text = form.get("text")
  const file = form.get("document")
  if ([url, text, file].filter((v) => v !== null).length !== 1)
    return bad("Send one of a link, the posting's text, or a file.")

  let input: PastedJob
  if (typeof url === "string") {
    const link = URL.canParse(url.trim()) ? new URL(url.trim()) : null
    if (!link || (link.protocol !== "http:" && link.protocol !== "https:"))
      return bad("That is not a web link. Paste one that starts with https://.")
    input = { kind: "link", url: link.href }
  } else if (typeof text === "string") {
    const posting = text.trim()
    if (posting.length < 200)
      return bad("Paste the whole posting, not just the title.")
    if (posting.length > 50_000)
      return bad(
        "That is longer than one posting. Paste only the job you want."
      )
    input = { kind: "text", text: posting }
  } else if (file instanceof File) {
    const mimeType = fileType(file)
    if (
      !acceptedResumeTypes.includes(
        mimeType as (typeof acceptedResumeTypes)[number]
      )
    ) {
      return bad("Upload the posting as a PDF, Markdown, or plain-text file.")
    }
    if (file.size > MAX_FILE_BYTES) return bad("Keep the file under 4 MB.")
    input = {
      kind: "file",
      name: file.name,
      mimeType,
      bytes: new Uint8Array(await file.arrayBuffer()),
    }
  } else {
    return bad("Send a link, the posting's text, or a file.")
  }

  const events = tailorPastedJob(input)
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await events.next()
      if (done) controller.close()
      else controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`))
    },
    async cancel() {
      await events.return(undefined)
    },
  })
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  })
}
