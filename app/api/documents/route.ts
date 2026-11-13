import { z } from "zod"

import { findDocument } from "@/lib/applications"
import { documentKinds } from "@/lib/applications/document"
import { renderPdf } from "@/lib/applications/pdf"
import { findJob } from "@/lib/jobs/review"
import { getSetting } from "@/lib/settings"

// A link written before a job had one application also names a search. It is ignored, so the link still opens.
const wanted = z.object({ jobId: z.uuid(), kind: z.enum(documentKinds) })

const fileName = (parts: string[]) =>
  parts
    .join(" ")
    .replace(/[^\w.-]+/g, "-")
    .replace(/^-+|-+$/g, "")

/** A stored document as a PDF, with the user's contact details added at the top. */
export async function GET(request: Request) {
  const parsed = wanted.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success) return new Response("Not a document address.", { status: 400 })
  const { jobId, kind } = parsed.data

  const job = await findJob(jobId)
  const document = job && (await findDocument(jobId, kind))
  if (!document) return new Response("That document has not been written.", { status: 404 })

  const contact = (await getSetting("contact")) ?? {}
  const pdf = await renderPdf(kind, document, contact)
  const name_ = fileName([contact.name ?? "", kind, job.company]) || kind
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${name_}.pdf"`,
      "Cache-Control": "no-store",
    },
  })
}
