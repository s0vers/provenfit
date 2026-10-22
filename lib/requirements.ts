import "server-only"

import { z } from "zod"

import type { JobPosting } from "@/lib/domain"
import { generateJson } from "@/lib/llm"
import { store } from "@/lib/store"

const RequirementSchema = z.object({
  text: z
    .string()
    .describe(
      "One concrete requirement in the posting's own terms, e.g. '5+ years of React'"
    ),
  importance: z.enum(["must", "nice"]),
  kind: z.enum([
    "skill",
    "experience",
    "domain",
    "location",
    "authorization",
    "education",
    "other",
  ]),
})

const JobRequirementsSchema = z.object({
  summary: z.string().describe("One sentence on what the role actually does"),
  seniority: z
    .string()
    .describe("Junior, mid, senior, staff, lead, or unclear"),
  requirements: z
    .array(RequirementSchema)
    .describe("4 to 8 requirements, the ones that decide a hire first"),
})
export type JobRequirements = z.infer<typeof JobRequirementsSchema>

const BatchSchema = z.object({
  postings: z.array(JobRequirementsSchema.extend({ id: z.string() })),
})

const SYSTEM = `You read job postings and pull out what the employer actually requires.
Ignore company boilerplate, benefits, and equal-opportunity text. Split compound requirements so each line tests one thing.
Mark a requirement "must" only when the posting states it as required; preferred, bonus, or nice-to-have items are "nice".
Location and work-authorization constraints count as requirements when stated.`

/** Posting text cannot open or close the tag that wraps it. */
export const neutralizeTags = (text: string) =>
  text.replace(/<(?=\/?posting)/gi, "\u2039")

/**
 * Requirements per posting, extracted once and cached on the posting row. Uncached postings go to the fast
 * model in a single batched call, so a run pays for one extraction no matter how many it reviews.
 */
export async function requirementsFor(
  jobs: JobPosting[],
  runId?: string
): Promise<Map<string, JobRequirements>> {
  const cached = await store.requirements(jobs.map((j) => j.id))
  const missing = jobs.filter((j) => !cached.has(j.id))
  if (!missing.length) return cached

  const postings = missing
    .map(
      (j) =>
        `<posting id="${j.id}">\n${neutralizeTags(`${j.title} at ${j.company}\nLocation: ${j.location}\n${j.description.slice(0, 5000)}`)}\n</posting>`
    )
    .join("\n\n")
  const { value } = await generateJson(BatchSchema, {
    purpose: "extract-requirements",
    runId,
    system: SYSTEM,
    parts: [
      {
        type: "text",
        text: `Extract requirements for each posting. Return one entry per posting id.\n\n${postings}`,
      },
    ],
  })
  const known = new Set(missing.map((j) => j.id))
  for (const { id, ...requirements } of value.postings) {
    // An empty extraction is cached too, so a posting with nothing to extract is not re-paid every run.
    if (!known.has(id)) continue
    cached.set(id, requirements)
    await store.saveRequirements(id, requirements)
  }
  return cached
}
