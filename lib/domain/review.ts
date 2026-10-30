import { z } from "zod"

import type { RetrievalHit } from "@/lib/domain/facts"
import type { Warnings } from "@/lib/domain/warnings"

export type RequirementEvidence = {
  requirement: string
  importance: "must" | "nice"
  hits: RetrievalHit[]
}

export const JudgementSchema = z.object({
  score: z.number().int().min(0).max(100).describe("Overall fit from 0 to 100"),
  verdict: z.enum(["strong", "good", "stretch", "poor"]),
  summary: z
    .string()
    .describe("One sentence on why, under 25 words, written to the candidate"),
  requirements: z
    .array(
      z.object({
        requirement: z
          .string()
          .describe(
            "A concrete requirement taken from the posting, under 12 words"
          ),
        ref: z
          .string()
          .describe(
            "Its number in the REQUIREMENTS list, such as R3; empty when it is not listed there"
          ),
        status: z.enum(["met", "partial", "missing"]),
        evidence: z
          .array(z.string())
          .describe(
            "Ids of the profile chunks that prove it; empty when missing"
          ),
        note: z.string().describe("Under 10 words"),
      })
    )
    .describe("The 4 to 7 requirements that matter most"),
})

export type Judgement = z.infer<typeof JudgementSchema> & {
  /** What the per-requirement searches found, pooled by fused score. The reviewer reads the whole knowledge base. */
  retrieved: RetrievalHit[]
  /** What the per-requirement searches found, before the reviewer read it. */
  perRequirement?: RequirementEvidence[]
  model: string
  provider?: string
  /** Set when the review ran without the posting's requirement list. */
  warnings?: Warnings
}
