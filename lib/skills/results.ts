import { z } from "zod"

import { line, removedLine, writtenDocument } from "@/lib/applications/document"
import { stages } from "@/lib/applications/stages"
import { requirement, statuses } from "@/lib/jobs/requirement"
import { collections } from "@/lib/knowledge/collections"
import { entryHeader } from "@/lib/knowledge/entry"

// What each skill returns. This file holds only shapes, so the components that render results can import it
// without pulling server code into the browser.

/** A statement that was not saved, with the details in it that its source does not state. */
const leftOut = z.object({ text: z.string(), missing: z.array(z.string()) })

const restated = z.object({ id: z.string(), text: z.string(), source: z.string() })

export const importDocumentResult = z.object({
  kind: z.literal("import_document"),
  name: z.string(),
  collection: z.enum(collections),
  /** The facts that belong to no entry. */
  facts: z.array(z.string()),
  /** The parts of the user's background the document lists, in its order. A card stored before has none. */
  entries: z.array(entryHeader.extend({ facts: z.array(z.string()) })).optional(),
  added: z.number(),
  duplicate: z.boolean(),
  /** Statements the model wrote that name something the document does not, so they were not saved. */
  leftOut: z.array(leftOut).default([]),
  /** Addresses the card offers to add to the user's links. Only the card reads them; no model is told. */
  links: z.array(z.string()).default([]),
  /** Older facts a resume says again, which the card offers to retire. */
  known: z.array(restated).optional(),
  /** Facts of the resume this one replaced that it does not say again, which the card offers to retire. */
  gone: z.array(restated).optional(),
  /** Where an older fact gives a date the resume does not, said in one sentence each. */
  disagrees: z.array(z.string()).optional(),
})

export const findJobsResult = z.object({
  kind: z.literal("find_jobs"),
  search: z.string(),
  titles: z.array(z.string()),
  found: z.number(),
  /** How many of those had not been seen before. */
  fresh: z.number(),
  failed: z.array(z.object({ source: z.string(), reason: z.string() })),
})

/** Positions the agent suggests searching for, shown as a list the user edits and confirms. */
export const proposeSearchResult = z.object({
  kind: z.literal("propose_search"),
  search: z.string(),
  titles: z.array(z.string()),
  /** Empty when the user named no country. */
  country: z.string(),
})

export const pickJobsResult = z.object({
  kind: z.literal("pick_jobs"),
  search: z.string(),
  /** Whether there were facts to rank against. Without them the order is only newest first. */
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
      /** Why feedback or a learning moved the rank, or null. */
      note: z.string().nullable(),
      /** One status per requirement once the posting has been reviewed, in the order the review lists them. */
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

/** What both writers return: the document after the claim check, and the lines that check took out. */
export const documentResult = z.object({
  kind: z.enum(["build_resume", "build_cv", "write_cover_letter"]),
  jobId: z.string(),
  title: z.string(),
  company: z.string(),
  document: writtenDocument,
  removed: z.array(removedLine),
  /** Lines left out to fit a resume on one page. A card stored before has none. */
  trimmed: z.array(z.string()).optional(),
  /** More than one only when a resume could not be fitted to one page. */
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
      /** For a term the document lacks: whether a fact states it, so adding it would be honest. */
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
  /** Empty when the posting was pasted as text. */
  url: z.string(),
  /** True when the page says the posting is no longer open. */
  closed: z.boolean(),
  /** When the job was already stored: when it was first found, and the searches that found it. */
  found: z.object({ at: z.string(), by: z.array(z.string()) }).optional(),
})

export const importGithubResult = z.object({
  kind: z.literal("import_github"),
  username: z.string(),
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
  /** Repositories the model could not be asked about this time. They are read again on the next import. */
  failed: z.array(z.string()).default([]),
  /** The account's address, for the card to offer adding to the user's links, unless it is there already. */
  links: z.array(z.string()).default([]),
})

export const learnFromFeedbackResult = z.object({
  kind: z.literal("learn_from_feedback"),
  title: z.string(),
  company: z.string(),
  reason: z.string().nullable(),
  /** The learning proposed from the reason. It does nothing until the user approves it. */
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
  questions: z.array(z.object({ id: z.string(), requirement: z.string(), askedBy: z.number() })),
})

export const reevaluateResult = z.object({
  kind: z.literal("reevaluate"),
  searches: z.number(),
  /** Reviews still out of date after this run. */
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
          /** The job, so its row opens in place. A report stored before rows did has none. */
          jobId: z.string().optional(),
          title: z.string(),
          company: z.string(),
          proof: z.array(z.enum(statuses)),
        }),
      ),
    }),
  ),
  /** Why the reviews ended early, such as the budget being spent. Null when they did not. */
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
      /** The requirement or part of the posting the question comes from. */
      about: z.string(),
      /** What to say, each point proven by the facts it carries. Empty when no fact answers the question. */
      points: z.array(line),
    }),
  ),
})

/** A sign-in to GitHub the user finishes on GitHub's own site, by typing this code there. */
export const connectGithubResult = z.object({
  kind: z.literal("connect_github"),
  userCode: z.string(),
  verificationUri: z.string(),
  expiresAt: z.string(),
  /** Where the user picks the repositories Provenfit may read, once they are signed in. */
  chooseUrl: z.string(),
})

/** A node of the profile map, opened: its spellings, its facts, the nodes it connects to and what it proves. */
export const mapNodeResult = z.object({
  kind: z.literal("map_node"),
  key: z.string(),
  name: z.string(),
  spellings: z.array(z.string()),
  hidden: z.boolean(),
  facts: z.array(z.object({ id: z.string(), text: z.string() })),
  connections: z.array(z.object({ key: z.string(), name: z.string(), facts: z.number() })),
  proof: z.object({ requirements: z.number(), jobs: z.number() }),
})
export type MapNodeResult = z.infer<typeof mapNodeResult>

/** Every result card, told apart by `kind`. A message carries one of these when a skill or a button made it. */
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
])
export type SkillResult = z.infer<typeof skillResult>
