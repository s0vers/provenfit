import { createElement } from "react"

import { contentDisposition, fileSlug } from "@/lib/format"
import {
  GeneralDocument,
  generalDocuments,
  type GeneralDocumentKind,
} from "@/lib/pdf/documents"
import { renderFitted } from "@/lib/pdf/fit"
import { store } from "@/lib/store"

/** The all-purpose resume.pdf (always one page) and cv.pdf, rendered from the current profile on every request. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ doc: string }> }
) {
  const { doc } = await params
  const kind = doc.replace(/\.pdf$/, "") as GeneralDocumentKind
  const kb = await store.knowledgeBase()
  if (!Object.hasOwn(generalDocuments, kind) || !doc.endsWith(".pdf") || !kb)
    return new Response("Not found", { status: 404 })

  const variant = generalDocuments[kind]
  const { buffer } = await renderFitted(
    variant.ladder,
    variant.maxPages,
    (fit) => createElement(GeneralDocument, { profile: kb.profile, kind, fit })
  )
  const fileName = `${fileSlug(kb.profile.name)}-${kind === "cv" ? "CV" : "Resume"}.pdf`
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition("attachment", fileName),
    },
  })
}
