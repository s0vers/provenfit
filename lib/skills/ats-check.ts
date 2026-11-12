import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { findDocument, saveAtsResult } from "@/lib/applications"
import { findJob } from "@/lib/jobs/review"
import { findSearch } from "@/lib/jobs/searches"
import { retrieve } from "@/lib/knowledge/retrieve"

import { defineSkill, type SkillContext } from "./define"
import { NoSuchSearch } from "./find-jobs"
import type { atsCheckResult } from "./results"
import { NoSuchJob } from "./review-job"

const maxKeywords = 15
const descriptionChars = 8000

const system = `You list the terms an applicant tracking system would look for in applications to a job posting.

Give tools, technologies, methods, certifications and role titles, each written exactly as the posting writes
it, in one to three words. Leave out soft traits such as "communication" and anything about the company.
Give at most ${maxKeywords}, the most important first.`

const keywordsRead = z.object({ keywords: z.array(z.string().min(1)) })

/** The model step on its own, which is what the skill's eval measures. */
export async function readKeywords(
  posting: { title: string; company: string; description: string },
  context: SkillContext,
) {
  const read = await generate({
    name: "ats-keywords",
    tier: "fast",
    schema: keywordsRead,
    system,
    prompt: `${posting.title} at ${posting.company}\n\n${posting.description.slice(0, descriptionChars)}`,
    timeoutMs: 45_000,
    ...context,
  })
  // A term listed twice in different capitals is one term, kept in the spelling it had first.
  const distinct = new Map<string, string>()
  for (const term of read.keywords.map((one) => one.trim()).filter(Boolean))
    if (!distinct.has(term.toLowerCase())) distinct.set(term.toLowerCase(), term)
  return [...distinct.values()].slice(0, maxKeywords)
}

// An ATS matches text, not meaning, so this does too: case and punctuation aside, the term must be there.
const plain = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/\.js\b/g, "")
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim()} `

/** Whether a term appears in a text as an ATS would find it: as whole words, in any case, plural or not. */
export function mentions(text: string, term: string) {
  const haystack = plain(text)
  const needle = plain(term)
  return haystack.includes(needle) || haystack.includes(`${needle.trimEnd()}s `)
}

export class NotWritten extends Error {}

export const atsCheck = defineSkill({
  name: "ats_check",
  description:
    "Check a written resume or CV against its posting the way an applicant tracking system would: which of the posting's terms the document contains, and which missing ones the user's facts could support. Use it after build_resume or build_cv.",
  input: z.object({
    search: z.string().min(1),
    jobId: z.uuid(),
    document: z.enum(["resume", "cv"]).default("resume"),
  }),
  run: async (
    { search: name, jobId, document: kind },
    context,
  ): Promise<z.infer<typeof atsCheckResult>> => {
    const search = await findSearch(name)
    if (!search) throw new NoSuchSearch(`There is no search called "${name}".`)
    const job = await findJob(jobId)
    if (!job) throw new NoSuchJob("That posting is not stored.")
    const written = await findDocument(search.id, job.id, kind)
    if (!written) throw new NotWritten(`No ${kind} has been written for that posting yet.`)

    const text = written.sections
      .flatMap((section) => [section.heading, ...section.lines.map((one) => one.text)])
      .join("\n")
    const terms = await readKeywords(job, context)
    const keywords = await Promise.all(
      terms.map(async (term) => {
        const found = mentions(text, term)
        // A missing term is worth adding only when a fact states it; otherwise adding it would be a lie.
        const inFacts =
          !found && (await retrieve(term, { limit: 3 })).some((fact) => mentions(fact.text, term))
        return { term, found, inFacts }
      }),
    )
    const result = {
      found: keywords.filter((one) => one.found).length,
      total: keywords.length,
      keywords,
    }
    await saveAtsResult(search.id, job.id, kind, result)
    const { id, title, company } = job
    return { kind: "ats_check", jobId: id, title, company, document: kind, ...result }
  },
})
