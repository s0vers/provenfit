import { Badge } from "@/components/ui/badge"
import type { z } from "zod"

import { pdfPath, type DocumentKind } from "@/lib/applications/document"
import type { documentResult } from "@/lib/skills/results"
import { ButtonLink } from "@/components/button-link"
import { JobActions } from "./job-actions"

const names = { build_resume: "Resume", build_cv: "CV", write_cover_letter: "Cover letter" }
const kinds: Record<string, DocumentKind> = {
  build_resume: "resume",
  build_cv: "cv",
  write_cover_letter: "cover_letter",
}

/** A written document. Every line shown is proven or claims nothing; what could not be proven is listed apart. */
export function DocumentCard({ result }: { result: z.infer<typeof documentResult> }) {
  const { kind, search, jobId, title, company, document, removed } = result
  const pdf = pdfPath(search, jobId, kinds[kind])
  const proven = document.sections
    .flatMap((section) => section.lines)
    .filter((one) => one.evidence.length).length
  return (
    <section className="rounded-card px-4 py-3.5 shadow-card">
      <header className="flex items-center gap-2.5">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-medium">{names[kind]}</h3>
          <p className="truncate text-[13px] text-muted-foreground">
            {title} · {company}
          </p>
        </div>
        <ButtonLink size="sm" variant="secondary" href={pdf} external>
          PDF
        </ButtonLink>
        <Badge className="bg-proof-wash text-proof tabular-nums">
          {proven} {proven === 1 ? "line" : "lines"} proven
        </Badge>
      </header>
      <div className="mt-3 flex flex-col gap-3.5 border-t border-border pt-3.5">
        {document.sections.map((section, index) => (
          <div key={index}>
            {section.heading && (
              <h4 className="mb-1 text-xs font-medium text-muted-foreground">{section.heading}</h4>
            )}
            {section.lines.map((one, position) => (
              <p
                key={position}
                className="text-sm"
                // The facts behind a line, for anyone who hovers to check it.
                title={one.evidence.map((fact) => `${fact.text} (${fact.source.name})`).join("\n")}
              >
                {one.text}
              </p>
            ))}
          </div>
        ))}
      </div>
      {removed.length > 0 && (
        <div className="mt-3.5 rounded-xl bg-open-wash px-3 py-2.5 text-[13px] text-open-ink">
          <h4 className="font-medium">
            {removed.length} {removed.length === 1 ? "line" : "lines"} removed
          </h4>
          <ul className="mt-1 flex flex-col gap-1.5">
            {removed.map((one, index) => (
              <li key={index}>
                {one.text} <span className="opacity-80">{one.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* What comes next for this job, where the document just landed, so the user need not scroll back to it. */}
      <div className="mt-3 border-t border-border pt-2.5">
        <JobActions
          search={result.search}
          job={{ id: result.jobId, title: result.title, company: result.company }}
          reviewed
        />
      </div>
    </section>
  )
}
