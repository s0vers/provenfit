import "server-only"

import type { z } from "zod"

import {
  JudgementSchema,
  someWarnings,
  type JobPosting,
  type Judgement,
  type KnowledgeBase,
  type Warnings,
} from "@/lib/domain"
import { knowledgeBlock } from "@/lib/knowledge"
import { generateJson } from "@/lib/llm"
import {
  gatherEvidence,
  requirementsBlock,
  type Evidence,
} from "@/lib/match/evidence"
import { postingBlock, STATUS_RULES } from "@/lib/match/prompts"
import { withModelSlot } from "@/lib/match/slots"

const MUST_HAVE_CAP = 55

/**
 * The cap holds whatever score the model gave: a requirement the extraction marked "must" and the review
 * marked missing brings the score down to the cap. Importance comes from the extraction, matched by R number,
 * because the review restates requirements in its own words.
 */
function capForMissingMustHave(
  judgement: z.infer<typeof JudgementSchema>,
  evidence: Evidence
) {
  const musts = new Set(
    evidence.perRequirement.flatMap((r, i) =>
      r.importance === "must" ? [`R${i + 1}`] : []
    )
  )
  const missed = judgement.requirements.some(
    (r) => r.status === "missing" && musts.has(r.ref.trim())
  )
  if (!missed || judgement.score <= MUST_HAVE_CAP) return judgement
  return { ...judgement, score: MUST_HAVE_CAP, verdict: "stretch" as const }
}

export const JUDGE_SYSTEM = `You screen job postings for one candidate. You only know the candidate through the evidence chunks, each in a <chunk id="..."> tag.
The posting's requirements have been extracted for you, each with the chunks a search found closest to it. Those are leads, not verdicts: read the chunks and decide yourself.
Judge each listed requirement. Cite chunk ids for every requirement you mark met or partial, and never cite an id that is not in the evidence.
Give each requirement its R number from REQUIREMENTS as ref.
A missing must-have (required years, a core skill, location or work authorization the candidate cannot meet) caps the score at ${MUST_HAVE_CAP}.
Calibrate: 85 and up is strong, 70 to 84 good, 50 to 69 a stretch, below 50 poor.
${STATUS_RULES}`

/** Reviews one posting in a shared model slot. */
export const judge = (...args: Parameters<typeof review>) =>
  withModelSlot(() => review(...args))

async function review(
  kb: KnowledgeBase,
  job: JobPosting,
  jobVector: number[],
  runId?: string
): Promise<Judgement> {
  const warnings: Warnings = {}
  const evidence = await gatherEvidence(job, jobVector, runId, warnings)
  const requirements = requirementsBlock(evidence)
  const { value, model, provider } = await generateJson(JudgementSchema, {
    purpose: "judge",
    runId,
    context: knowledgeBlock(kb),
    system: JUDGE_SYSTEM,
    parts: [
      {
        type: "text",
        text: `${requirements ? `REQUIREMENTS\n${requirements}\n\n` : ""}POSTING\n${postingBlock(job)}`,
      },
    ],
  })
  const known = new Set(kb.chunks.map((c) => c.id))
  const capped = capForMissingMustHave(value, evidence)
  return {
    ...capped,
    requirements: capped.requirements.map((r) => ({
      ...r,
      evidence: r.evidence.filter((id) => known.has(id)),
    })),
    retrieved: evidence.pooled,
    perRequirement: evidence.perRequirement,
    model,
    provider,
    warnings: someWarnings(warnings),
  }
}
