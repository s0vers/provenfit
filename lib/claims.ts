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

// Every claim is listed, but only the problems are written out in words: most claims pass, and quoting each one
// was most of the check's output.
const ClaimsSchema = z.object({
  passages: z.array(
    z.object({
      location: z.string().describe("The passage's label, such as P2 or B0.1"),
      evidence: z
        .array(z.string())
        .describe(
          "One entry per factual claim in the passage, in order: the id of the resume chunk that supports it, or an empty string if none does"
        ),
    })
  ),
  unsupported: z
    .array(
      z.object({
        location: z.string(),
        kind: z
          .enum(["adds", "lacks"])
          .describe(
            '"lacks" when the claim says the candidate has not done or does not have something; otherwise "adds"'
          ),
        claim: z
          .string()
          .describe("The unsupported claim, quoted exactly from the passage"),
        reason: z
          .string()
          .describe(
            "What the resume says instead, or that it is silent; under 25 words"
          ),
      })
    )
    .describe("Each claim given empty evidence"),
})

const SYSTEM = `You fact-check application documents against the candidate's resume, which is the only source of truth.
Split every passage into its factual claims about the candidate: each activity, responsibility, scope, frequency, skill, metric, and outcome. Judge each one separately, and list every claim, not only the problems.
A claim is supported only when a resume chunk states it or plainly implies it; name that chunk. It is unsupported when it adds anything the resume does not contain, even if it sounds plausible for the role. Words like "routinely", "independently", "led", or "owned" are claims too and need support.
Skip statements about the employer, the role, or the candidate's interest in it. Refer to the person only as "the resume" or "the candidate", never with a pronoun.
List each passage's claims as its evidence: the supporting chunk's id, or an empty string for an unsupported claim. Quote only the unsupported claims, each with its reason.`

/** Only confirmed career facts count as support; search rules, past applications, and guesses do not. */
const facts = (kb: KnowledgeBase) =>
  kb.chunks.filter(
    (c) =>
      c.status === "confirmed" && c.kind !== "guidance" && c.kind !== "history"
  )

// Each fact goes by a short ref, not its id: the model writes one per claim, and slug ids were most of its output.
const ref = (i: number) => `c${i + 1}`

/**
 * The resume the check reads, in the store's fixed chunk order, so it is the same for every posting and stays
 * cached.
 */
const resumeBlock = (kb: KnowledgeBase) =>
  `RESUME\n${facts(kb)
    .map((c, i) => `<chunk id="${ref(i)}">\n${c.header}\n${c.text}\n</chunk>`)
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
  const passages = claimPassages(docs, kb).filter((p) => p.location !== "H")
  const { value, model } = await generateJson(ClaimsSchema, {
    purpose: "check-claims",
    runId,
    context: resumeBlock(kb),
    system: SYSTEM,
    parts: [
      {
        type: "text",
        text: `PASSAGES TO CHECK\n${passages
          .map((p) => `[${p.location}] ${p.text}`)
          .join("\n\n")}`,
      },
    ],
  })
  const known = new Set(facts(kb).map((_, i) => ref(i)))
  // A passage with a quote of either kind is accounted for, so a dropped "lacks" claim does not flag its passage.
  const quoted = new Set(value.unsupported.map((c) => c.location))
  // A claim that names no real chunk is not supported, and it has no quote of its own unless the model listed it
  // as unsupported, so the whole passage stands in. The model believed the id was real, so asking it to quote
  // only then would not work.
  const unquoted = new Set(
    value.passages
      .filter(
        (p) =>
          !quoted.has(p.location) && p.evidence.some((id) => !known.has(id))
      )
      .map((p) => p.location)
  )
  return {
    checkedAt: new Date().toISOString(),
    model,
    unsupported: [
      // A statement of absence cannot overclaim, and flagging it would send an honest disclaimer to the reviser.
      ...value.unsupported
        .filter((c) => c.kind === "adds")
        .map(({ location, claim, reason }) => ({
          location,
          claim,
          reason: reason || "No resume chunk supports this.",
        })),
      ...passages
        .filter((p) => unquoted.has(p.location))
        .map((p) => ({
          location: p.location,
          claim: p.text,
          reason: "No resume chunk supports this.",
        })),
      ...voiceSlips(docs, kb),
      ...droppedNumbers(docs, kb),
      ...confidentialSlips(docs, kb),
    ],
  }
}
