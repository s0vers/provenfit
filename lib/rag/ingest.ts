import "server-only"

import { ProfileSchema, type Profile } from "@/lib/domain"
import { generateJson } from "@/lib/llm"
import type { LlmPart } from "@/lib/llm-types"

export const acceptedResumeTypes = [
  "application/pdf",
  "text/plain",
  "text/markdown",
] as const
export const acceptedDocumentTypes = [
  ...acceptedResumeTypes,
  "application/json",
] as const

/** Browsers send no type for .md files on some systems; the extension decides then. */
export function fileType(file: File) {
  if (file.type) return file.type
  if (file.name.endsWith(".md")) return "text/markdown"
  if (file.name.endsWith(".json")) return "application/json"
  return "text/plain"
}

const EXTRACT_SYSTEM = `You convert a resume into structured data.
Copy facts exactly as written. Never invent, infer, or embellish employers, titles, dates, metrics, or skills.
Keep every bullet point, lightly cleaned of formatting artifacts. Use an empty string or empty list for anything the resume does not state.
Group skills into short categories such as Languages, Frameworks, Cloud, Data, Tools.`

export async function extractProfile(file: {
  bytes: Uint8Array
  mimeType: string
}): Promise<Profile> {
  const document: LlmPart =
    file.mimeType === "application/pdf"
      ? { type: "pdf", data: Buffer.from(file.bytes).toString("base64") }
      : { type: "text", text: new TextDecoder().decode(file.bytes) }
  const { value } = await generateJson(ProfileSchema, {
    purpose: "extract-profile",
    system: EXTRACT_SYSTEM,
    parts: [document, { type: "text", text: "Extract this resume." }],
  })
  return value
}
