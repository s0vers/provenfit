import { z } from "zod"

// Shapes only, with no database code, so the components that draw a document can import this file.

export const documentKinds = ["resume", "cv", "cover_letter"] as const
export type DocumentKind = (typeof documentKinds)[number]

/** What each kind of document is called wherever one is listed or linked. */
export const documentNames: Record<DocumentKind, string> = {
  resume: "Resume",
  cv: "CV",
  cover_letter: "Cover letter",
}

/** Where a stored document is served as a PDF. A job has one application, so its id names it. */
export const pdfPath = (jobId: string, kind: DocumentKind) =>
  `/api/documents?${new URLSearchParams({ jobId, kind })}`

const evidence = z.object({
  factId: z.string(),
  text: z.string(),
  source: z.object({ name: z.string(), origin: z.string() }),
})

/** One line of a written document with the facts it rests on. A line that claims nothing has none. */
export const line = z.object({ text: z.string(), evidence: z.array(evidence) })
export type Line = z.infer<typeof line>

/**
 * A role, project or qualification as a document shows it: its header copied from the user's entry, never
 * written by a model, and the lines written under it.
 */
export const documentEntry = z.object({
  title: z.string(),
  organisation: z.string(),
  place: z.string(),
  starts: z.string(),
  ends: z.string(),
  link: z.string(),
  lines: z.array(line),
})
export type DocumentEntry = z.infer<typeof documentEntry>

/**
 * What a section holds, which says how it is drawn. A skill line is "Label: items". A section stored before
 * sections had kinds is plain: a heading and its lines.
 */
export const sectionKinds = [
  "plain",
  "summary",
  "skills",
  "roles",
  "projects",
  "education",
] as const

/** A written document. Every line that says something about the user carries the facts that prove it. */
export const writtenDocument = z.object({
  sections: z.array(
    z.object({
      heading: z.string(),
      kind: z.enum(sectionKinds).default("plain"),
      lines: z.array(line).default([]),
      entries: z.array(documentEntry).default([]),
    }),
  ),
})
export type WrittenDocument = z.infer<typeof writtenDocument>
export type Section = WrittenDocument["sections"][number]

/** An entry's dates as a document writes them: "October 2023 – December 2025", or the one it gives. */
export const datesOf = (entry: { starts: string; ends: string }) =>
  [entry.starts, entry.ends].filter(Boolean).join(" – ")

/** An entry's header as one line of text, which is how an applicant tracking system reads it. */
export const headerOf = (entry: DocumentEntry) =>
  [entry.title, entry.organisation, entry.place, datesOf(entry)].filter(Boolean).join(", ")

/**
 * A document's lines in reading order: each section's own lines, then each entry's header, as a line that cites
 * nothing, and the lines under it.
 */
export const documentLines = (document: WrittenDocument): Line[] =>
  document.sections.flatMap((section) => [
    ...section.lines,
    ...section.entries.flatMap((entry) => [
      { text: headerOf(entry), evidence: [] },
      ...entry.lines,
    ]),
  ])

/** A line the claim check could not trace to a fact. It was taken out of the document, with the reason. */
export const removedLine = z.object({ text: z.string(), reason: z.string() })
export type RemovedLine = z.infer<typeof removedLine>
