import type { PastedJob } from "@/lib/jobs/pasted"
import { startPaste } from "@/lib/pipeline"
import { acceptedResumeTypes, fileType } from "@/lib/rag/ingest"

const MAX_FILE_BYTES = 4 * 1024 * 1024

const bad = (error: string) => Response.json({ error }, { status: 400 })

/** Multipart with exactly one of `url`, `text`, or a `document` file. Starts a paste task and answers with its id. */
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

  const started = await startPaste(input)
  return "conflict" in started
    ? Response.json({ taskId: started.conflict }, { status: 409 })
    : Response.json({ taskId: started.taskId }, { status: 202 })
}
