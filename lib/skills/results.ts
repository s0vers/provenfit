import { z } from "zod"

import { line, removedLine, writtenDocument } from "@/lib/applications/document"
import { stages } from "@/lib/applications/stages"
import { requirement, statuses } from "@/lib/jobs/requirement"
import { collections } from "@/lib/knowledge/collections"
import { entryHeader } from "@/lib/knowledge/entry"

const leftOut = z.object({ text: z.string(), missing: z.array(z.string()) })

const restated = z.object({ id: z.string(), text: z.string(), source: z.string() })

export const importDocumentResult = z.object({
  kind: z.literal("import_document"),
  name: z.string(),
  collection: z.enum(collections),
  facts: z.array(z.string()),
  entries: z.array(entryHeader.extend({ facts: z.array(z.string()) })).optional(),
  added: z.number(),
  duplicate: z.boolean(),
  leftOut: z.array(leftOut).default([]),
  links: z.array(z.string()).default([]),
  known: z.array(restated).optional(),
  gone: z.array(restated).optional(),
  disagrees: z.array(z.string()).optional(),
})

export const findJobsResult = z.object({
  kind: z.literal("find_jobs"),
  search: z.string(),
  titles: z.array(z.string()),
  found: z.number(),
  fresh: z.number(),
  failed: z.array(z.object({ source: z.string(), reason: z.string() })),
})

export const proposeSearchResult = z.object({
  kind: z.literal("propose_search"),
  search: z.string(),
  titles: z.array(z.string()),
  country: z.string(),
})

export const pickJobsResult = z.object({
  kind: z.literal("pick_jobs"),
  search: z.string(),
  ranked: z.boolean(),
  matches: z.array(
    z.object({
      jobId: z.string(),
      title: z.string(),
      company: z.string(),
      location: z.string(),
      url: z.string(),
      source: z.string(),
      rank: z.number(),
      note: z.string().nullable(),
      proof: z.array(z.enum(statuses)).nullable(),
    }),
  ),
})

export const reviewJobResult = z.object({
  kind: z.literal("review_job"),
  jobId: z.string(),
  title: z.string(),
  company: z.string(),
  location: z.string(),
  url: z.string(),
  summary: z.string(),
  requirements: z.array(requirement),
})

export const documentResult = z.object({
  kind: z.enum(["build_resume", "build_cv", "write_cover_letter"]),
  jobId: z.string(),
  title: z.string(),
  company: z.string(),
  document: writtenDocument,
  removed: z.array(removedLine),
  trimmed: z.array(z.string()).optional(),
  pages: z.number().optional(),
})

export const atsCheckResult = z.object({
  kind: z.literal("ats_check"),
  jobId: z.string(),
  title: z.string(),
  company: z.string(),
  document: z.enum(["resume", "cv"]),
  found: z.number(),
  total: z.number(),
  keywords: z.array(
    z.object({
      term: z.string(),
      found: z.boolean(),
      inFacts: z.boolean(),
    }),
  ),
})

export const readPostingResult = z.object({
  kind: z.literal("read_posting"),
  jobId: z.string(),
  title: z.string(),
  company: z.string(),
  location: z.string(),
  remote: z.boolean(),
  salary: z.string(),
  url: z.string(),
  closed: z.boolean(),
  found: z.object({ at: z.string(), by: z.array(z.string()) }).optional(),
})

export const importGithubResult = z.object({
  kind: z.literal("import_github"),
  username: z.string().optional(),
  repository: z.string().optional(),
  repos: z.array(
    z.object({
      fullName: z.string(),
      url: z.string(),
      facts: z.array(z.string()),
      added: z.number(),
      duplicate: z.boolean(),
      leftOut: z.array(leftOut).default([]),
    }),
  ),
  failed: z.array(z.string()).default([]),
  links: z.array(z.string()).default([]),
})

export const learnFromFeedbackResult = z.object({
  kind: z.literal("learn_from_feedback"),
  title: z.string(),
  company: z.string(),
  reason: z.string().nullable(),
  proposed: z
    .object({
      id: z.string(),
      statement: z.string(),
      direction: z.enum(["avoid", "prefer"]),
      terms: z.array(z.string()),
    })
    .nullable(),
})

export const askGapsResult = z.object({
  kind: z.literal("ask_gaps"),
  questions: z.array(
    z.object({
      id: z.string(),
      requirement: z.string(),
      askedBy: z.number(),
      askedInChat: z.number().default(0),
    }),
  ),
})

export const reevaluateResult = z.object({
  kind: z.literal("reevaluate"),
  searches: z.number(),
  stale: z.number(),
  reviewed: z.array(
    z.object({ title: z.string(), company: z.string(), proof: z.array(z.enum(statuses)) }),
  ),
})

export const dailySearchResult = z.object({
  kind: z.literal("daily_search"),
  searches: z.array(
    z.object({
      name: z.string(),
      found: z.number(),
      fresh: z.number(),
      reviewed: z.array(
        z.object({
          jobId: z.string().optional(),
          title: z.string(),
          company: z.string(),
          proof: z.array(z.enum(statuses)),
        }),
      ),
    }),
  ),
  stopped: z.string().nullable(),
})

export const trackApplicationResult = z.object({
  kind: z.literal("track_application"),
  title: z.string(),
  company: z.string(),
  stage: z.enum(stages),
})

export const interviewPrepResult = z.object({
  kind: z.literal("interview_prep"),
  jobId: z.string(),
  title: z.string(),
  company: z.string(),
  questions: z.array(
    z.object({
      question: z.string(),
      about: z.string(),
      points: z.array(line),
    }),
  ),
})

export const connectGithubResult = z.object({
  kind: z.literal("connect_github"),
  userCode: z.string(),
  verificationUri: z.string(),
  expiresAt: z.string(),
  chooseUrl: z.string(),
})

export const connectModelResult = z.object({
  kind: z.literal("connect_model"),
  offer: z.string(),
  host: z.string(),
  state: z.enum(["waiting", "tried", "declined"]),
})
export type ConnectModelResult = z.infer<typeof connectModelResult>

export const mapNodeResult = z.object({
  kind: z.literal("map_node"),
  key: z.string(),
  name: z.string(),
  spellings: z.array(z.string()),
  hidden: z.boolean(),
  facts: z.array(z.object({ id: z.string(), text: z.string() })),
  connections: z.array(z.object({ key: z.string(), name: z.string(), facts: z.number() })),
  proof: z.object({ requirements: z.number(), jobs: z.number() }),
  suggested: z.array(z.object({ phrase: z.string(), support: z.number() })).default([]),
  boosts: z
    .array(
      z.object({
        id: z.string(),
        statement: z.string(),
        state: z.enum(["proposed", "approved"]),
        enabled: z.boolean(),
      }),
    )
    .default([]),
})
export type MapNodeResult = z.infer<typeof mapNodeResult>

export const skillResult = z.discriminatedUnion("kind", [
  importDocumentResult,
  findJobsResult,
  proposeSearchResult,
  pickJobsResult,
  reviewJobResult,
  documentResult,
  atsCheckResult,
  readPostingResult,
  importGithubResult,
  connectGithubResult,
  learnFromFeedbackResult,
  askGapsResult,
  reevaluateResult,
  dailySearchResult,
  trackApplicationResult,
  interviewPrepResult,
  mapNodeResult,
  connectModelResult,
])
export type SkillResult = z.infer<typeof skillResult>
