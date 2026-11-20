import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { untrusted } from "@/lib/ai/untrusted"
import { findDocument, saveAtsResult } from "@/lib/applications"
import { documentLines } from "@/lib/applications/document"
import { findJob } from "@/lib/jobs/job"
import { mentions } from "@/lib/jobs/terms"
import { spelledOnMap } from "@/lib/knowledge/map"
import { retrieve } from "@/lib/knowledge/retrieve"

import { defineSkill, NotReady, type SkillContext } from "./define"
import type { atsCheckResult } from "./results"
import { NoSuchJob } from "./review-job"

const maxKeywords = 15
const descriptionChars = 8000

const system = `You list the terms an applicant tracking system would look for in applications to a job posting.

Give tools, technologies, methods, certifications and role titles, each written exactly as the posting writes
it, in one to three words. Leave out soft traits such as "communication" and anything about the company.
Give at most ${maxKeywords}, the most important first.`

const keywordsRead = z.object({ keywords: z.array(z.string().min(1)) })

export async function readKeywords(
  posting: { title: string; company: string; description: string },
  context: SkillContext,
) {
  const described = untrusted("job_posting", posting.description.slice(0, descriptionChars))
  const read = await generate({
    name: "ats-keywords",
    tier: "fast",
    schema: keywordsRead,
    system: `${system}\n\n${described.rule}`,
    prompt: `${posting.title} at ${posting.company}\n\n${described.block}`,
    timeoutMs: 45_000,
    ...context,
  })
  const distinct = new Map<string, string>()
  for (const term of read.keywords.map((one) => one.trim()).filter(Boolean))
    if (!distinct.has(term.toLowerCase())) distinct.set(term.toLowerCase(), term)
  return [...distinct.values()].slice(0, maxKeywords)
}

export async function factsBacking() {
  const onMap = await spelledOnMap()
  return async (term: string) =>
    onMap(term) || (await retrieve(term, { limit: 3 })).some((fact) => mentions(fact.text, term))
}

const notWritten = (kind: "resume" | "cv", jobId: string) =>
  new NotReady(`No ${kind} has been written for that posting yet.`, {
    name: kind === "resume" ? "build_resume" : "build_cv",
    input: { jobId },
  })

export const atsCheck = defineSkill({
  name: "ats_check",
  description:
    "Check a written resume or CV against its posting as an applicant tracking system would. Use it after build_resume or build_cv.",
  input: z.object({ jobId: z.uuid(), document: z.enum(["resume", "cv"]).default("resume") }),
  cost: { typical: { fast: { input: 2500, output: 150 } } },
  ready: async ({ jobId, document: kind }) => {
    if ((await findJob(jobId)) && !(await findDocument(jobId, kind))) throw notWritten(kind, jobId)
  },
  run: async ({ jobId, document: kind }, context): Promise<z.infer<typeof atsCheckResult>> => {
    const job = await findJob(jobId)
    if (!job) throw new NoSuchJob("That posting is not stored.")
    const written = await findDocument(job.id, kind)
    if (!written) throw notWritten(kind, jobId)

    const text = [
      ...written.sections.map((section) => section.heading),
      ...documentLines(written).map((one) => one.text),
    ].join("\n")
    const [terms, backed] = await Promise.all([readKeywords(job, context), factsBacking()])
    const keywords = await Promise.all(
      terms.map(async (term) => {
        const found = mentions(text, term)
        const inFacts = !found && (await backed(term))
        return { term, found, inFacts }
      }),
    )
    const result = {
      found: keywords.filter((one) => one.found).length,
      total: keywords.length,
      keywords,
    }
    await saveAtsResult(job.id, kind, result)
    const { id, title, company } = job
    return { kind: "ats_check", jobId: id, title, company, document: kind, ...result }
  },
})
