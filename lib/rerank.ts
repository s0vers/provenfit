import "server-only"

import { z } from "zod"

import type {
  JobPosting,
  KnowledgeBase,
  RankedJob,
  VerdictFeedback,
} from "@/lib/domain"
import { FUNNEL, interleave } from "@/lib/funnel"
import { generateJson } from "@/lib/llm"
import { neutralizeTags } from "@/lib/text"

const RerankSchema = z.object({
  scores: z.array(
    z.object({
      id: z.string(),
      relevance: z
        .number()
        .int()
        .min(0)
        .max(10)
        .describe("How well this candidate fits, 0 to 10"),
      reason: z.string().describe("Under 15 words"),
      hiresCandidate: z
        .boolean()
        .describe(
          "False only when the posting text restricts hiring to places that exclude where the candidate lives"
        ),
    })
  ),
})

/** The most recent marks the model reads, per verdict. */
const MARKS_SHOWN = 10

const SYSTEM = `You are a recruiter doing a fast first pass. Given one candidate and a list of postings, score each posting 0 to 10 for how well the candidate fits it.
Weigh role type and seniority first, then core skills, then location and work authorization. A posting outside the candidate's field scores 0 to 2 however many keywords overlap.
Read the experience each posting asks for, quoted under "Asks". When it asks for more years than the candidate's seniority covers, score it lower the wider the gap: several years beyond what they have scores 4 or less, however well the rest fits. A title word such as Senior, with no years asked, is not a gap by itself.
Also read each posting for where it hires. Set hiresCandidate to false when the text limits candidates to countries, regions, or time zones that exclude where the candidate lives, such as "US only", "must be based in the EU", or "within 2 hours of EST". Otherwise set it to true.
The candidate lists postings they marked. Score postings like a "Not a fit" one lower, for the reason it did not fit, but never lower a posting only because it is at the same company. Postings like an "Applied to" one are what the candidate wants more of.`

/**
 * Listwise rerank of the retrieval shortlist. Retrieval is good at recall but cannot read a posting the way
 * a recruiter does; fast-model calls over the list reorder it before the expensive per-posting review. A list
 * longer than one call reads is dealt out across calls run at once, so each call scores the same spread of ranks.
 */
/**
 * Returns the reordered shortlist without postings whose text rules out hiring where the candidate lives,
 * and how many those were. Postings already known to hire there are never dropped on the model's word.
 */
export async function rerank(
  kb: KnowledgeBase,
  jobs: JobPosting[],
  ranked: RankedJob[],
  home: string,
  knownEligible: Set<string>,
  feedback: VerdictFeedback[],
  runId?: string
): Promise<{ ranked: RankedJob[]; ineligible: number }> {
  const { profile, preferences } = kb
  const candidate = [
    `${profile.name}, ${profile.headline}`,
    profile.summary,
    `Roles: ${profile.experience.map((e) => `${e.title} at ${e.company} (${e.start} to ${e.end})`).join("; ")}`,
    `Skills: ${profile.skills.flatMap((g) => g.items).join(", ")}`,
    preferences.desiredRoles.length
      ? `Wants: ${preferences.desiredRoles.join(", ")}`
      : "",
    preferences.seniority ? `Seniority: ${preferences.seniority}` : "",
    preferences.workAuthorization
      ? `Work authorization: ${preferences.workAuthorization}`
      : "",
    preferences.locations.length
      ? `Locations: ${preferences.locations.join(", ")}${preferences.remoteOnly ? ", remote only" : ""}`
      : "",
    home ? `Lives in ${home}` : "",
    ...marks(feedback, "unfit", "Not a fit"),
    ...marks(feedback, "applied", "Applied to"),
  ]
    .filter(Boolean)
    .join("\n")
  const byId = new Map(jobs.map((j) => [j.id, j]))
  const parts = await Promise.all(
    interleave(ranked, FUNNEL.rerank.perCall).map(async (part) => {
      const postings = part
        .map((r) => byId.get(r.jobId)!)
        .map(
          (j) =>
            `<posting id="${j.id}">${neutralizeTags(`${j.title} at ${j.company} | ${j.location} | ${j.tags.slice(0, 8).join(", ")}\n${j.description.slice(0, 700)}${asks(j.description)}`)}</posting>`
        )
        .join("\n")
      const { value } = await generateJson(RerankSchema, {
        purpose: "rerank",
        runId,
        system: SYSTEM,
        parts: [
          {
            type: "text",
            text: `CANDIDATE\n${candidate}\n\nPOSTINGS\n${postings}\n\nScore every posting id.`,
          },
        ],
      })
      return value.scores
    })
  )
  const scores = new Map(parts.flat().map((s) => [s.id, s]))
  const excluded = (r: RankedJob) =>
    home !== "" &&
    !knownEligible.has(r.jobId) &&
    scores.get(r.jobId)?.hiresCandidate === false
  const kept = ranked
    .filter((r) => !excluded(r))
    .map((r) => ({
      ...r,
      rerank: scores.get(r.jobId)?.relevance,
      rerankReason: scores.get(r.jobId)?.reason,
    }))
    .sort((a, b) => (b.rerank ?? -1) - (a.rerank ?? -1) || b.fused - a.fused)
  return { ranked: kept, ineligible: ranked.length - kept.length }
}

/** Where a posting states the years it asks for, which usually sits past the excerpt the model reads. */
const asks = (description: string) => {
  const quotes = [
    ...description.matchAll(
      /[^.;\n]{0,60}\b\d{1,2}\s*\+?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?\s*)?years?\b[^.;\n]{0,40}/gi
    ),
  ]
    .slice(0, 2)
    .map((m) => m[0].trim())
  return quotes.length ? `\nAsks: ${quotes.join(" | ")}` : ""
}

const marks = (
  feedback: VerdictFeedback[],
  verdict: VerdictFeedback["verdict"],
  label: string
) =>
  feedback
    .filter((f) => f.verdict === verdict)
    .slice(0, MARKS_SHOWN)
    .map((f) =>
      neutralizeTags(
        `${label}: ${f.title} at ${f.company}${f.note ? ` (${f.note})` : ""}`
      )
    )
