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

/** Where a stored document is served as a PDF. The search and the posting together name the application. */
export const pdfPath = (search: string, jobId: string, kind: DocumentKind) =>
  `/api/documents?${new URLSearchParams({ search, jobId, kind })}`

const evidence = z.object({
  factId: z.string(),
  text: z.string(),
  source: z.object({ name: z.string(), origin: z.string() }),
})

/** One line of a written document with the facts it rests on. A line that claims nothing has none. */
export const line = z.object({ text: z.string(), evidence: z.array(evidence) })
export type Line = z.infer<typeof line>

/** A written document. Every line that says something about the user carries the facts that prove it. */
export const writtenDocument = z.object({
  sections: z.array(z.object({ heading: z.string(), lines: z.array(line) })),
})
export type WrittenDocument = z.infer<typeof writtenDocument>

/** A line the claim check could not trace to a fact. It was taken out of the document, with the reason. */
export const removedLine = z.object({ text: z.string(), reason: z.string() })
export type RemovedLine = z.infer<typeof removedLine>
