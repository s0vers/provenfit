import "server-only"

import { z } from "zod"

import { chunkKinds, type ChangeSummary, type Chunk } from "@/lib/domain"
import { addFacts } from "@/lib/knowledge/add-facts"
import { factHeader } from "@/lib/knowledge/facts"
import { step } from "@/lib/knowledge/progress"
import { readOnce, type Upload } from "@/lib/knowledge/sources"
import { currentKnowledgeBase } from "@/lib/knowledge/view"
import { generateJson } from "@/lib/llm"
import type { LlmPart } from "@/lib/llm-types"
import { factId } from "@/lib/rag/chunk"

const DocumentFactsSchema = z.object({
  facts: z.array(
    z.object({
      kind: z.enum(chunkKinds),
      title: z
        .string()
        .describe(
          "Short, specific, and unique, such as 'Applied to Acme, Frontend Engineer'"
        ),
      text: z
        .string()
        .describe(
          "The fact itself, self-contained: name the employer, role, project, or date it is about"
        ),
      status: z.enum(["confirmed", "inferred", "stale", "conflict"]),
      note: z
        .string()
        .describe("Why the status is not confirmed; empty when confirmed"),
    })
  ),
})

const DOCUMENT_SYSTEM = `You turn a document about one job seeker into atomic facts for their knowledge base. A retrieval system later finds single facts to judge job fit and write applications, so each fact must stand on its own.
One topic per fact: one role, one project, one skill group, one past application, one search rule. Keep every concrete detail (dates, numbers, technologies, outcomes). Never invent or embellish.
Kinds: experience, project, skills, education, certifications, summary for career facts; preferences for what they want (roles, locations, pay, remote); guidance for search rules, exclusions, and ranking principles; history for past applications and their outcomes; note for anything else useful.
Status: confirmed when the document states it as fact; inferred when it is a guess or deduction; stale when the document says it is outdated; conflict when the document says sources disagree, with both versions in the note.
Leave out sensitive personal details even if present: date of birth, religion, marital status, family members' names, street address, blood group, government ids, and references' contact details.`

/** The model's half of a document import: the document as atomic facts, before any are stored. */
export async function extractDocumentFacts(file: Upload, fileName: string) {
  const part: LlmPart =
    file.mimeType === "application/pdf"
      ? { type: "pdf", data: Buffer.from(file.bytes).toString("base64") }
      : { type: "text", text: new TextDecoder().decode(file.bytes) }
  const { value } = await generateJson(DocumentFactsSchema, {
    purpose: "extract-facts",
    system: DOCUMENT_SYSTEM,
    parts: [
      part,
      { type: "text", text: `Extract the facts from ${fileName}.` },
    ],
  })
  return value
}

/**
 * Notes, exported knowledge bases, past search logs: a document becomes atomic facts, each checked against
 * what is known. A near-identical fact is skipped (or only takes the document's status), so importing the
 * same notes twice changes nothing.
 */
export async function ingestDocument(
  file: Upload,
  fileName: string
): Promise<ChangeSummary> {
  step("read", `Reading ${fileName}`)
  const kb = await currentKnowledgeBase()
  const { value } = await readOnce("document", file, fileName, () => {
    step("extract", "Splitting it into facts")
    return extractDocumentFacts(file, fileName)
  })
  const source = `document:${fileName}`
  const drafts: Chunk[] = value.facts.map((f) => ({
    id: factId(f.kind, f.title),
    kind: f.kind,
    title: f.title,
    header: factHeader(f.kind, f.title, kb?.profile.name ?? ""),
    context: "",
    text: f.text,
    status: f.status,
    source,
    note: f.status === "confirmed" ? "" : f.note,
    updatedAt: "",
  }))
  return addFacts(drafts, source, `Imported ${fileName}`)
}
