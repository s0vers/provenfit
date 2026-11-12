import "server-only"

import { z } from "zod"

import { isScreenable, quotedFrom, tightened } from "@/lib/ats-keywords"
import {
  AtsKeywordsSchema,
  type AtsKeyword,
  type JobPosting,
} from "@/lib/domain"
import { generateJson } from "@/lib/llm"
import { store } from "@/lib/store"
import { neutralizeTags } from "@/lib/text"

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

// Requirements come first, so the keywords' importance can follow them.
const PostingReadSchema = JobRequirementsSchema.extend(AtsKeywordsSchema.shape)

const SYSTEM = `You read one job posting twice over: for what the employer actually requires, then for the keywords a keyword-matching ATS would screen it for, in terms of the candidate.
Requirements: ignore company boilerplate, benefits, and equal-opportunity text. Split compound requirements so each line tests one thing.
Mark a requirement "must" only when the posting states it as required; preferred, bonus, or nice-to-have items are "nice".
Location and work-authorization constraints count as requirements when stated.
Keywords: take only terms the posting states, in its own spelling. Skip benefits, perks, and company boilerplate.
Never take the company's own industry, product, customers, or features as a keyword: "a platform for property management companies" asks nothing of the candidate. A domain counts only when the posting asks for experience in it.
Each keyword is a short literal term of one to three words, as it would appear on a resume: a skill, tool, platform, certification, domain, or title. Never a descriptive phrase such as "production code experience" or "autonomous work"; a resume would not contain it word for word.
Work style, personality, years of experience, seniority, and employment type are not keywords ("generalist", "autonomous", "ownership", "mid-level", "full-time"), even when a must requirement states them; the fit review judges those.
A keyword's importance follows your requirements: "must" only for a term a must requirement names. A tool from the company's stack, a description of the work, or one of several areas the role may cover is "nice", unless a must requirement names it.
For each keyword, quote the posting's own words it comes from, copied exactly in the posting's language. Never translate the quote, even when the keyword itself is English.`

type PostingRead = { requirements: JobRequirements; keywords: AtsKeyword[] }

/** Reads in flight by posting id, so the review, the writer, and the score asking at once share one call. */
const reading = new Map<string, Promise<PostingRead>>()

/**
 * One fast-model call per posting returns both its requirements and its ATS keywords, and both are cached on the
 * posting row. A keyword the posting never names is dropped: the model cannot score a resume against a term the
 * employer never wrote. An empty result is cached too, so a posting with nothing to extract is not re-read.
 */
function readPosting(job: JobPosting, runId?: string): Promise<PostingRead> {
  const inFlight = reading.get(job.id)
  if (inFlight) return inFlight
  const read = (async () => {
    const { value } = await generateJson(PostingReadSchema, {
      purpose: "read-posting",
      runId,
      system: SYSTEM,
      parts: [
        {
          type: "text",
          text: `POSTING\n${neutralizeTags(`${job.title} at ${job.company}\nLocation: ${job.location}\n${job.description.slice(0, 8000)}`)}`,
        },
      ],
    })
    const { keywords: extracted, ...requirements } = value
    const posting = `${job.title}\n${job.description}`
    const keywords = extracted
      .filter(isScreenable)
      .map(tightened)
      .flatMap((k) => quotedFrom(posting, k) ?? [])
    await Promise.all([
      store.saveRequirements(job.id, requirements),
      store.saveAtsKeywords(job.id, keywords),
    ])
    return { requirements, keywords }
  })().finally(() => reading.delete(job.id))
  reading.set(job.id, read)
  return read
}

/**
 * Requirements per posting, cached on the posting row. Postings not read yet are read in parallel, one call
 * each, which also caches their ATS keywords.
 */
export async function requirementsFor(
  jobs: JobPosting[],
  runId?: string
): Promise<Map<string, JobRequirements>> {
  const cached = await store.requirements(jobs.map((j) => j.id))
  const unread = jobs.filter((j) => !cached.has(j.id))
  const reads = await Promise.all(unread.map((j) => readPosting(j, runId)))
  for (const [i, { requirements }] of reads.entries())
    cached.set(unread[i].id, requirements)
  return cached
}

/** The posting's ATS keywords, cached on the posting row. Reading them reads the requirements too. */
export async function postingKeywords(
  job: JobPosting,
  runId?: string
): Promise<AtsKeyword[]> {
  return (
    (await store.atsKeywords(job.id)) ??
    (await readPosting(job, runId)).keywords
  )
}
