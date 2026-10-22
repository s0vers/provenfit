import "server-only"

import { z } from "zod"

import type { JobPosting, KnowledgeBase, RankedJob } from "@/lib/domain"
import { generateJson } from "@/lib/llm"
import { neutralizeTags } from "@/lib/requirements"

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

const SYSTEM = `You are a recruiter doing a fast first pass. Given one candidate and a list of postings, score each posting 0 to 10 for how well the candidate fits it.
Weigh role type and seniority first, then core skills, then location and work authorization. A posting outside the candidate's field scores 0 to 2 however many keywords overlap.
Also read each posting for where it hires. Set hiresCandidate to false when the text limits candidates to countries, regions, or time zones that exclude where the candidate lives, such as "US only", "must be based in the EU", or "within 2 hours of EST". Otherwise set it to true.`

/**
 * Listwise rerank of the retrieval shortlist. Retrieval is good at recall but cannot read a posting the way
 * a recruiter does; one fast-model call over the whole list reorders it before the expensive per-posting review.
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
  ]
    .filter(Boolean)
    .join("\n")
  const byId = new Map(jobs.map((j) => [j.id, j]))
  const postings = ranked
    .map((r) => byId.get(r.jobId)!)
    .map(
      (j) =>
        `<posting id="${j.id}">${neutralizeTags(`${j.title} at ${j.company} | ${j.location} | ${j.tags.slice(0, 8).join(", ")}\n${j.description.slice(0, 700)}`)}</posting>`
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
  const scores = new Map(value.scores.map((s) => [s.id, s]))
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
