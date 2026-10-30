import type { Judgement } from "@/lib/domain/review"
import type { JobPosting } from "@/lib/domain/jobs"
import type {
  RankedJob,
  SearchCriteria,
  SourceResult,
} from "@/lib/domain/search"

export const stageIds = ["fetch", "embed", "rank", "rerank", "judge"] as const
export type StageId = (typeof stageIds)[number]

export type PipelineEvent =
  | { type: "run"; runId: string; criteria: SearchCriteria }
  | {
      type: "stage"
      stage: StageId
      status: "running" | "done" | "skipped"
      detail: string
    }
  | { type: "sources"; results: SourceResult[] }
  | { type: "memory"; hidden: number; decided: number; remembered: number }
  | { type: "eligibility"; hidden: number; home: string }
  | { type: "closed"; hidden: number }
  | { type: "ranked"; jobs: JobPosting[]; ranked: RankedJob[] }
  | { type: "reranked"; jobs: JobPosting[]; ranked: RankedJob[] }
  | { type: "judging"; jobId: string }
  | { type: "judged"; jobId: string; judgement: Judgement }
  | { type: "judge-failed"; jobId: string; message: string }
  | { type: "done"; runId: string }
  | { type: "error"; message: string }

export type PasteEvent =
  | { type: "stage"; stage: "read" | "review" | "write"; detail: string }
  | { type: "done"; applicationId: string }
