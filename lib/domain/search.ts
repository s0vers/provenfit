import { z } from "zod"

import { sourceIds, type JobPosting, type SourceId } from "@/lib/domain/jobs"
import type { Judgement } from "@/lib/domain/review"

/**
 * One title the search looks for. `chosen` is a desired role from preferences, kept verbatim; the rest are proposed
 * from the profile: the current title, the same work under other labels, one step up, and an adjacent move.
 */
export type PlanTitle = {
  title: string
  kind: "chosen" | "current" | "lateral" | "stretch" | "pivot"
}

/** The titles a search covers when nothing is typed. `basis` hashes what it was made from; a change remakes it. */
export type SearchPlan = {
  titles: PlanTitle[]
  basis: string
  createdAt: string
}

export const SearchCriteriaSchema = z.object({
  /** Optional focus. Empty searches the plan's titles. */
  query: z.string().trim().max(80).default(""),
  location: z.string().trim().max(80),
  remoteOnly: z.boolean(),
  minScore: z.number().int().min(0).max(100),
  sources: z.array(z.enum(sourceIds)).min(1),
  includeSeen: z.boolean().default(false),
  /** Hide postings that cannot hire where the candidate lives. */
  onlyEligible: z.boolean().default(true),
})
export type SearchCriteria = z.infer<typeof SearchCriteriaSchema>

/** The search Provenfit repeats once a day while it is running. */
export type DailySearch = {
  enabled: boolean
  criteria: SearchCriteria
  updatedAt: string
}

export type SourceResult = {
  source: SourceId
  count: number
  error?: string
}

export type RankedJob = {
  jobId: string
  denseRank: number
  lexicalRank: number
  similarity: number
  fused: number
  /** 0 to 10 from the LLM reranker, when the posting reached that stage. */
  rerank?: number
  rerankReason?: string
  /** Where the posting hires, as checked against the candidate's home, such as "Open worldwide". */
  eligibility?: string
  /** How far your marks on similar postings moved `fused`, as a fraction: -0.2 is 20% lower. */
  feedback?: number
}

export type Run = {
  id: string
  criteria: SearchCriteria
  createdAt: string
  status: "running" | "done" | "failed" | "cancelled"
  error?: string
  /** Who started it. Runs from before the daily search have none and were manual. */
  trigger?: "manual" | "scheduled"
  /** The titles the boards were searched for. Runs from before the search plan have none. */
  titles?: string[]
  /** When a scheduled run was first opened, so the daily search card can tell new results from read ones. */
  openedAt?: string
  sources: SourceResult[]
  hiddenSeen?: number
  /** Postings left out because you marked them, or a posting they repost, before. */
  hiddenDecided?: number
  /** Postings left out because they cannot hire where the candidate lives. */
  hiddenIneligible?: number
  /** Postings left out because their link shows the job has closed. */
  hiddenClosed?: number
  jobs: JobPosting[]
  ranked: RankedJob[]
  judged: Record<string, Judgement>
  applications: Record<string, string>
}
