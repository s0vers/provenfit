import "server-only"

import { createHash } from "node:crypto"

import { z } from "zod"

import type { JobPosting } from "@/lib/domain"
import { readLink } from "@/lib/jobs/link-ladder"
import { isComplete } from "@/lib/jobs/posting-fields"
import { generateJson } from "@/lib/llm"
import type { LlmPart } from "@/lib/llm-types"

export type PastedJob =
  | { kind: "link"; url: string }
  | { kind: "text"; text: string }
  | { kind: "file"; name: string; mimeType: string; bytes: Uint8Array }

const PastedPostingSchema = z.object({
  isPosting: z
    .boolean()
    .describe(
      "False unless the input is one job posting, rather than a login wall, a job list, or an article"
    ),
  title: z.string(),
  company: z.string().describe("Empty string when absent"),
  location: z.string().describe("Empty string when absent"),
  remote: z.boolean(),
  salary: z.string().describe("Empty string when absent"),
  description: z
    .string()
    .describe(
      "The posting's full text, copied faithfully, including requirements, responsibilities, and location or eligibility notes"
    ),
})

const SYSTEM = `You read one job posting a candidate found and return its fields.
Copy the description faithfully. Remove only site navigation, cookie banners, and other listings; never summarize, shorten, or reword it.
Never invent a field. Use an empty string for anything the posting does not state.
remote is true only when the posting says the role can be done remotely.`

/** Hashes what was pasted, not the model's copy of it, which can differ between two reads of the same posting. */
const postingId = (input: PastedJob) => {
  const hash = createHash("sha256")
  if (input.kind === "file") hash.update(input.bytes)
  else
    hash.update(
      (input.kind === "link" ? input.url : input.text)
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase()
    )
  return `pasted-${hash.digest("hex").slice(0, 24)}`
}

/** Reads a link, pasted text, or a posting file into a posting. The id follows the content, so pasting a job twice reuses its cached work. */
export async function readPastedJob(
  input: PastedJob,
  traceId: string
): Promise<JobPosting> {
  const id = postingId(input)
  const url = input.kind === "link" ? input.url : ""
  let posting: LlmPart
  if (input.kind === "link") {
    const read = await readLink(input.url)
    // A board API or JSON-LD that states the whole posting needs no model to read it.
    if (read.posting && isComplete(read.posting))
      return { id, source: "pasted", url, tags: [], ...read.posting }
    posting = { type: "text", text: read.text }
  } else
    posting =
      input.kind === "text"
        ? { type: "text", text: input.text }
        : input.mimeType === "application/pdf"
          ? { type: "pdf", data: Buffer.from(input.bytes).toString("base64") }
          : { type: "text", text: new TextDecoder().decode(input.bytes) }
  const { value } = await generateJson(PastedPostingSchema, {
    purpose: "extract-posting",
    runId: traceId,
    system: SYSTEM,
    parts: [posting, { type: "text", text: "Return this posting's fields." }],
  })
  if (!value.isPosting)
    throw new Error(
      "That does not look like a job posting. Paste the posting itself, or a link to one job."
    )
  const { title, company, location, remote, salary, description } = value
  return {
    id,
    source: "pasted",
    title,
    company,
    location,
    remote,
    url,
    description,
    tags: [],
    salary,
    postedAt: "",
  }
}
