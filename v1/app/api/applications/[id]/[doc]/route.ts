import { createElement } from "react"

import type { Application, KnowledgeBase } from "@/lib/domain"
import { contentDisposition, fileSlug } from "@/lib/format"
import { CoverLetterDocument, renderResume } from "@/lib/pdf/documents"
import { fullFit, renderFitted } from "@/lib/pdf/fit"
import { store } from "@/lib/store"

type Render = (
  kb: KnowledgeBase,
  application: Application
) => ReturnType<typeof renderResume>

const documents: Record<string, { suffix: string; render: Render }> = {
  "resume.pdf": { suffix: "Resume", render: renderResume },
  "cover-letter.pdf": {
    suffix: "Cover Letter",
    render: (kb, application) =>
      renderFitted([fullFit], 1, () =>
        createElement(CoverLetterDocument, { profile: kb.profile, application })
      ),
  },
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; doc: string }> }
) {
  const { id, doc } = await params
  const entry = Object.hasOwn(documents, doc) ? documents[doc] : undefined
  const [application, kb] = await Promise.all([
    store.application(id),
    store.knowledgeBase(),
  ])
  if (!entry || !application || !kb)
    return new Response("Not found", { status: 404 })

  const { buffer } = await entry.render(kb, application)
  const fileName = `${fileSlug(kb.profile.name)}-${fileSlug(application.job.company)}-${fileSlug(entry.suffix)}.pdf`
  const download = new URL(request.url).searchParams.has("download")
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      // The same link must never show an older draft after an edit.
      "Cache-Control": "no-store",
      "Content-Disposition": contentDisposition(
        download ? "attachment" : "inline",
        fileName
      ),
    },
  })
}
