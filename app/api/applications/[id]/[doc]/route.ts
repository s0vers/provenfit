import { createElement } from "react"

import type { Application, Profile } from "@/lib/domain"
import { CoverLetterDocument, renderResume } from "@/lib/pdf/documents"
import { fullFit, renderFitted } from "@/lib/pdf/fit"
import { store } from "@/lib/store"

type Render = (
  profile: Profile,
  application: Application
) => ReturnType<typeof renderResume>

const documents: Record<string, { suffix: string; render: Render }> = {
  "resume.pdf": { suffix: "Resume", render: renderResume },
  "cover-letter.pdf": {
    suffix: "Cover Letter",
    render: (profile, application) =>
      renderFitted([fullFit], 1, () =>
        createElement(CoverLetterDocument, { profile, application })
      ),
  },
}

const slug = (s: string) =>
  s
    .replace(/[^\w]+/g, " ")
    .trim()
    .replace(/\s+/g, "-")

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

  const { buffer, level, pages } = await entry.render(kb.profile, application)
  const fileName = `${slug(kb.profile.name)}-${slug(application.job.company)}-${slug(entry.suffix)}.pdf`
  const download = new URL(request.url).searchParams.has("download")
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      // The same link must never show an older draft after an edit.
      "Cache-Control": "no-store",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName}"`,
      "X-Fit-Level": String(level),
      "X-Pages": String(pages),
    },
  })
}
