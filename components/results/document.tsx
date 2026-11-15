import { Badge } from "@/components/ui/badge"
import type { z } from "zod"

import {
  datesOf,
  documentLines,
  pdfPath,
  type DocumentKind,
  type Line,
} from "@/lib/applications/document"
import type { documentResult } from "@/lib/skills/results"
import { ButtonLink } from "@/components/button-link"
import { JobActions } from "./job-actions"

const names = { build_resume: "Resume", build_cv: "CV", write_cover_letter: "Cover letter" }
const kinds: Record<string, DocumentKind> = {
  build_resume: "resume",
  build_cv: "cv",
  write_cover_letter: "cover_letter",
}

/** One written line, with the facts behind it for anyone who hovers to check it. */
function Written({ line, bullet }: { line: Line; bullet?: boolean }) {
  return (
    <li
      className={bullet ? "ml-4 list-disc text-sm" : "list-none text-sm"}
      title={line.evidence.map((fact) => `${fact.text} (${fact.source.name})`).join("\n")}
    >
      {line.text}
    </li>
  )
}

/** A written document. Every line shown is proven or claims nothing; what could not be proven is listed apart. */
export function DocumentCard({ result }: { result: z.infer<typeof documentResult> }) {
  const { kind, jobId, title, company, document, removed, trimmed = [], pages = 1 } = result
  // A resume cut from entries with no role among them, which only the user can fill.
  const noRoles =
    kind === "build_resume" &&
    document.sections.some((section) => section.kind !== "plain") &&
    !document.sections.some((section) => section.kind === "roles")
  const notes = [
    ...(trimmed.length
      ? [`${trimmed.length} ${trimmed.length === 1 ? "line" : "lines"} left out to fit one page`]
      : []),
    ...(pages > 1 ? [`It runs to ${pages} pages: nothing more could be left out.`] : []),
    ...(noRoles ? ["Add a resume or tell me about your roles to fill Experience."] : []),
  ]
  const pdf = pdfPath(jobId, kinds[kind])
  const proven = documentLines(document).filter((one) => one.evidence.length).length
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
            <ul className="flex flex-col gap-0.5">
              {section.lines.map((one, position) => (
                <Written key={position} line={one} />
              ))}
            </ul>
            {section.entries.map((entry, position) => (
              <div key={position} className="mt-2 first:mt-0">
                <div className="flex items-baseline gap-2.5 text-sm">
                  <span className="min-w-0 flex-1 font-medium">
                    {entry.title}
                    {section.kind === "projects" && entry.organisation && (
                      <span className="font-normal text-muted-foreground">
                        {" "}
                        · {entry.organisation}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                    {datesOf(entry)}
                  </span>
                </div>
                {section.kind !== "projects" && (entry.organisation || entry.place) && (
                  <p className="text-[13px] text-muted-foreground">
                    {[entry.organisation, entry.place].filter(Boolean).join(", ")}
                  </p>
                )}
                <ul className="mt-0.5 flex flex-col gap-0.5">
                  {entry.lines.map((one, index) => (
                    <Written key={index} line={one} bullet />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ))}
      </div>
      {notes.map((note) => (
        <p key={note} className="mt-3 text-[13px] text-muted-foreground">
          {note}
        </p>
      ))}
      {removed.length > 0 && (
        <div className="mt-3.5 rounded-xl bg-open-wash px-3 py-2.5 text-[13px] text-open-ink">
          <h4 className="font-medium">
            {removed.length} {removed.length === 1 ? "line" : "lines"} removed
          </h4>
          <ul className="mt-1 flex flex-col gap-1.5">
            {removed.map((one, index) => (
              <li key={index}>
                {one.text} <span className="italic">{one.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* What comes next for this job, where the document just landed, so the user need not scroll back to it. */}
      <div className="mt-3 border-t border-border pt-2.5">
        <JobActions
          job={{ id: result.jobId, title: result.title, company: result.company }}
          reviewed
        />
      </div>
    </section>
  )
}
