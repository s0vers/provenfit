import { z } from "zod"

import type { AtsReport } from "@/lib/domain/ats"
import type { JobPosting } from "@/lib/domain/jobs"
import type { Warnings } from "@/lib/domain/warnings"

const ResumeRoleSchema = z.object({
  experienceIndex: z
    .number()
    .int()
    .describe("Index into the profile's experience list"),
  bullets: z.array(
    z.object({
      text: z
        .string()
        .describe(
          "Starts with a verb; no pronouns, never the candidate's name"
        ),
      citation: z
        .string()
        .describe("Id of the chunk this bullet is rewritten from"),
    })
  ),
})

/**
 * A tailored role as stored. The writer names roles by experienceIndex, but ingest re-sorts the experience list,
 * so the role's chunk id is the key that stays valid; the index is kept for rows written before roleId existed.
 */
export type ResumeRole = z.infer<typeof ResumeRoleSchema> & { roleId?: string }

/** What the writer returns. GeneratedDocs is the same shape with each role's chunk id added. */
export const GeneratedDocsSchema = z.object({
  coverLetter: z.object({
    greeting: z.string(),
    paragraphs: z
      .array(
        z.object({
          text: z.string(),
          citations: z
            .array(z.string())
            .describe("Ids of the profile chunks this paragraph relies on"),
        })
      )
      .describe("Three or four paragraphs"),
    closing: z.string(),
  }),
  resume: z.object({
    headline: z
      .string()
      .describe("Headline aimed at this role, true to the profile"),
    summary: z
      .string()
      .describe(
        "Three-sentence summary aimed at this role, in implied first person: no pronouns, never the candidate's name"
      ),
    skills: z
      .array(z.string())
      .describe(
        "Most relevant skills first; only skills present in the profile"
      ),
    experience: z.array(ResumeRoleSchema),
    projectNames: z
      .array(z.string())
      .describe(
        "Names of the profile projects worth showing, most relevant first"
      ),
  }),
  keywordsCovered: z
    .array(z.string())
    .describe("Posting keywords the documents address"),
})
type WriterOutput = z.infer<typeof GeneratedDocsSchema>
export type GeneratedDocs = Omit<WriterOutput, "resume"> & {
  resume: Omit<WriterOutput["resume"], "experience"> & {
    experience: ResumeRole[]
  }
}

export type ClaimCheck = {
  checkedAt: string
  model: string
  /**
   * What to fix after the writer's one revision pass: claims the resume does not support, third-person slips, and
   * numbers a rewritten bullet left out of its source. Empty means none.
   */
  unsupported: { location: string; claim: string; reason: string }[]
  /** How many of those the first draft had, before revision. */
  revisedFrom?: number
}

export const applicationStatuses = [
  "draft",
  "applied",
  "interviewing",
  "offer",
  "rejected",
] as const
export type ApplicationStatus = (typeof applicationStatuses)[number]

export const applicationStatusLabels: Record<ApplicationStatus, string> = {
  draft: "Draft",
  applied: "Applied",
  interviewing: "Interviewing",
  offer: "Offer",
  rejected: "Closed",
}

export const ApplicationPatchSchema = z.union([
  z.object({ status: z.enum(applicationStatuses) }),
  z.object({ archived: z.boolean() }),
  z.object({
    coverLetter: z.object({
      greeting: z.string().trim().min(1).max(200),
      paragraphs: z.array(z.string().trim().min(1).max(3000)).min(1).max(8),
      closing: z.string().trim().min(1).max(100),
    }),
  }),
])

/** Your own instruction, or `improve`: one targeted pass of edits that work in the ATS keywords the profile supports. */
export const ResumeEditSchema = z.union([
  z.object({ instruction: z.string().trim().min(3).max(1000) }),
  z.object({ improve: z.literal(true) }),
])
export type ResumeEdit = z.infer<typeof ResumeEditSchema>

/** A tailored resume as it stood before an AI edit replaced it; `instruction` is that edit and `note` the AI's reply to it. */
type ResumeVersion = {
  resume: GeneratedDocs["resume"]
  claimCheck?: ClaimCheck
  instruction: string
  note?: string
  editedAt: string
}

export type Application = {
  id: string
  /** Bumped on every save; a save from a copy older than the stored one is refused. */
  revision?: number
  /** The search run that found the job. For a pasted job, only the id its model calls are traced under; no run row exists. */
  runId: string
  job: JobPosting
  score: number
  docs: GeneratedDocs
  /** Chunk ids the writer was shown, in fused rank order. */
  evidence: string[]
  model?: string
  status?: ApplicationStatus
  statusChangedAt?: string
  /** Set while the application is archived; the list hides it. */
  archivedAt?: string
  /** Set once you edit the letter; the PDF then prints your words, not the model's. */
  editedAt?: string
  claimCheck?: ClaimCheck
  ats?: AtsReport
  /** Earlier tailored resumes, oldest first, capped at 10; undo restores the last. Read in order, they are the edit conversation. */
  resumeVersions?: ResumeVersion[]
  /** Steps that failed and left this application with less. The same step succeeding later deletes its key. */
  warnings?: Warnings
  createdAt: string
}
