import "server-only"

import { z } from "zod"

import type { ClaimCheck, GeneratedDocs, KnowledgeBase } from "@/lib/domain"
import { generateJson } from "@/lib/llm"
import {
  claimPassages,
  confidentialSlips,
  droppedNumbers,
  voiceSlips,
} from "@/lib/passages"

const ClaimsSchema = z.object({
  claims: z.array(
    z.object({
      location: z
        .string()
        .describe(
          "The label of the passage the claim is in, such as P2 or B0.1"
        ),
      claim: z
        .string()
        .describe(
          "One factual claim about the candidate, quoted exactly from the passage"
        ),
      evidence: z
        .string()
        .describe(
          "Id of the resume chunk that supports it, or an empty string if none does"
        ),
      verdict: z.enum(["supported", "unsupported"]),
      reason: z
        .string()
        .describe(
          "For unsupported claims: what the resume says instead, or that it is silent; under 25 words"
        ),
    })
  ),
})

const SYSTEM = `You fact-check application documents against the candidate's resume, which is the only source of truth.
Split every passage into its factual claims about the candidate: each activity, responsibility, scope, frequency, skill, metric, and outcome. Judge each one separately, and list every claim, not only the problems.
A claim is supported only when a resume chunk states it or plainly implies it; name that chunk. It is unsupported when it adds anything the resume does not contain, even if it sounds plausible for the role. Words like "routinely", "independently", "led", or "owned" are claims too and need support.
Skip statements about the employer, the role, or the candidate's interest in it. Refer to the person only as "the resume" or "the candidate", never with a pronoun.`

/**
 * The resume the check reads, in the store's fixed chunk order, so it is the same for every posting and stays
 * cached. Only confirmed career facts count as support; search rules, past applications, and guesses do not.
 */
const resumeBlock = (kb: KnowledgeBase) =>
  `RESUME\n${kb.chunks
    .filter(
      (c) =>
        c.status === "confirmed" &&
        c.kind !== "guidance" &&
        c.kind !== "history"
    )
    .map((c) => `<chunk id="${c.id}">\n${c.header}\n${c.text}\n</chunk>`)
    .join("\n")}`

/**
 * Faithfulness check: every passage is compared with the whole resume, not only the chunks the writer was
 * shown, so a claim the resume supports elsewhere is not flagged.
 */
export async function checkClaims(
  kb: KnowledgeBase,
  docs: GeneratedDocs,
  runId?: string
): Promise<ClaimCheck> {
  // The headline is a short pitch, not a factual claim, so only the checks below read it.
  const passages = claimPassages(docs, kb)
    .filter((p) => p.location !== "H")
    .map((p) => `[${p.location}] ${p.text}`)
    .join("\n\n")
  const { value, model } = await generateJson(ClaimsSchema, {
    purpose: "check-claims",
    runId,
    context: resumeBlock(kb),
    system: SYSTEM,
    parts: [{ type: "text", text: `PASSAGES TO CHECK\n${passages}` }],
  })
  const known = new Set(kb.chunks.map((c) => c.id))
  return {
    checkedAt: new Date().toISOString(),
    model,
    // A "supported" verdict that names no real chunk is not support.
    unsupported: [
      ...value.claims
        .filter((c) => c.verdict === "unsupported" || !known.has(c.evidence))
        .map(({ location, claim, reason }) => ({
          location,
          claim,
          reason: reason || "No resume chunk supports this.",
        })),
      ...voiceSlips(docs, kb),
      ...droppedNumbers(docs, kb),
      ...confidentialSlips(docs, kb),
    ],
  }
}
