import { z } from "zod"

export const documentKinds = ["resume", "cv", "cover_letter"] as const
export type DocumentKind = (typeof documentKinds)[number]

export const documentNames: Record<DocumentKind, string> = {
  resume: "Resume",
  cv: "CV",
  cover_letter: "Cover letter",
}

const unsafeInFileName = /[\\/:*?"<>|\p{Cc}]+/gu
const longestFileName = 150
const fileNamePart = (text: string) =>
  text
    .replace(unsafeInFileName, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "")

export function documentFileName(kind: DocumentKind, title: string, company: string) {
  const job = [fileNamePart(title), fileNamePart(company)].filter(Boolean).join(" at ")
  const name = [documentNames[kind], job].filter(Boolean).join(" - ")
  return `${fileNamePart(name.slice(0, longestFileName - 4))}.pdf`
}

export const asciiFileName = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^ -~]/g, "_")

export const pdfPath = (jobId: string, kind: DocumentKind) =>
  `/api/documents?${new URLSearchParams({ jobId, kind })}`

const evidence = z.object({
  factId: z.string(),
  text: z.string(),
  source: z.object({ name: z.string(), origin: z.string() }),
})

export const line = z.object({ text: z.string(), evidence: z.array(evidence) })
export type Line = z.infer<typeof line>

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

export const sectionKinds = [
  "plain",
  "summary",
  "skills",
  "roles",
  "projects",
  "education",
] as const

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

export const datesOf = (entry: { starts: string; ends: string }) =>
  [entry.starts, entry.ends].filter(Boolean).join(" – ")

export const headerOf = (entry: DocumentEntry) =>
  [entry.title, entry.organisation, entry.place, datesOf(entry)].filter(Boolean).join(", ")

export const documentLines = (document: WrittenDocument): Line[] =>
  document.sections.flatMap((section) => [
    ...section.lines,
    ...section.entries.flatMap((entry) => [
      { text: headerOf(entry), evidence: [] },
      ...entry.lines,
    ]),
  ])

export const removedLine = z.object({ text: z.string(), reason: z.string() })
export type RemovedLine = z.infer<typeof removedLine>
