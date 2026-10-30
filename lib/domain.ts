import { z } from "zod"

export const ProfileSchema = z.object({
  name: z.string(),
  headline: z
    .string()
    .describe("One-line professional title, e.g. 'Full-stack engineer'"),
  email: z.string().describe("Empty string when absent"),
  phone: z.string().describe("Empty string when absent"),
  location: z.string().describe("Empty string when absent"),
  links: z.array(z.object({ label: z.string(), url: z.string() })),
  summary: z
    .string()
    .describe("The resume's own summary, or a faithful two-sentence synthesis"),
  experience: z.array(
    z.object({
      title: z.string(),
      company: z.string(),
      location: z.string(),
      start: z.string(),
      end: z.string().describe("'Present' for a current role"),
      bullets: z.array(z.string()),
    })
  ),
  education: z.array(
    z.object({
      school: z.string(),
      degree: z.string(),
      start: z.string(),
      end: z.string(),
      details: z.string(),
    })
  ),
  skills: z.array(
    z.object({ category: z.string(), items: z.array(z.string()) })
  ),
  projects: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      tech: z.array(z.string()),
      url: z.string(),
    })
  ),
  certifications: z.array(z.string()),
})
export type Profile = z.infer<typeof ProfileSchema>

export const PreferencesSchema = z.object({
  about: z.string().max(4000),
  desiredRoles: z.array(z.string().min(1)).max(10),
  locations: z.array(z.string().min(1)).max(10),
  remoteOnly: z.boolean(),
  seniority: z.string().max(60),
  workAuthorization: z.string().max(200),
  salaryNote: z.string().max(200),
})
export type Preferences = z.infer<typeof PreferencesSchema>

export const emptyPreferences: Preferences = {
  about: "",
  desiredRoles: [],
  locations: [],
  remoteOnly: true,
  seniority: "",
  workAuthorization: "",
  salaryNote: "",
}

export const chunkKinds = [
  "summary",
  "experience",
  "project",
  "skills",
  "education",
  "certifications",
  "about",
  "preferences",
  "note",
  "guidance",
  "history",
] as const
export type ChunkKind = (typeof chunkKinds)[number]

/**
 * How far a fact can be trusted. The judge and the writer only assert confirmed facts; the others are leads,
 * and a retired fact stays in history but leaves retrieval.
 */
export type FactStatus =
  "confirmed" | "inferred" | "stale" | "conflict" | "retired"

/** One atomic fact in the knowledge base. Stored, embedded, and versioned on its own. */
export type Chunk = {
  id: string
  kind: ChunkKind
  title: string
  /** Situates the chunk inside the whole profile; prepended before embedding (contextual retrieval). */
  header: string
  /** Once an LLM-written sentence about the chunk; nothing writes it any more, and it is empty except on old rows. */
  context: string
  text: string
  experienceIndex?: number
  status: FactStatus
  /** Where it came from, such as "resume:cv.pdf", "document:notes.json", "chat", or "preferences". */
  source: string
  /** Why the status is what it is, such as the contradiction a conflict refers to. */
  note: string
  updatedAt: string
}

export type IndexedChunk = Chunk & { vector: number[] }

export type KnowledgeBase = {
  profile: Profile
  preferences: Preferences
  /** Every fact that is not retired. */
  chunks: IndexedChunk[]
  resumeFileName: string
  builtAt: string
}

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

export const sourceIds = [
  "web",
  "companies",
  "remotive",
  "himalayas",
  "jobicy",
  "remoteok",
  "arbeitnow",
  "bdjobs",
] as const
export type SourceId = (typeof sourceIds)[number]

/** Where a posting came from: a search source, or pasted in by the candidate. Pasted is never searched. */
type PostingOrigin = SourceId | "pasted"

/**
 * Each board's terms ask for a visible link back to it; the UI renders `homepage` next to every posting. An
 * `optIn` board is searched only when the candidate ticks it.
 */
export const sourceInfo: Record<
  PostingOrigin,
  { label: string; homepage: string; optIn?: true }
> = {
  remotive: { label: "Remotive", homepage: "https://remotive.com" },
  himalayas: { label: "Himalayas", homepage: "https://himalayas.app" },
  jobicy: { label: "Jobicy", homepage: "https://jobicy.com" },
  remoteok: { label: "Remote OK", homepage: "https://remoteok.com" },
  arbeitnow: { label: "Arbeitnow", homepage: "https://www.arbeitnow.com" },
  bdjobs: {
    label: "BDJobs",
    homepage: "https://bdjobs.com",
    // Its site's robots.txt turns crawlers away and its search API is unofficial.
    optIn: true,
  },
  web: { label: "Web search", homepage: "" },
  companies: { label: "Company job boards", homepage: "" },
  pasted: { label: "Added by you", homepage: "" },
}

/** The sources a new search ticks: every one but the opt-in boards, and web search only when the provider has it. */
export const defaultSources = (webSearch: boolean) =>
  sourceIds.filter((s) => (webSearch || s !== "web") && !sourceInfo[s].optIn)

export type JobPosting = {
  id: string
  source: PostingOrigin
  title: string
  company: string
  location: string
  remote: boolean
  url: string
  description: string
  tags: string[]
  salary: string
  postedAt: string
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

export type RetrievalHit = {
  chunkId: string
  denseRank: number | null
  lexicalRank: number | null
  denseScore: number
  lexicalScore: number
  fused: number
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

/** What you said about one posting. Any verdict hides it and its reposts from later searches. */
export const jobVerdicts = ["applied", "ignored", "unfit"] as const
export type JobVerdict = (typeof jobVerdicts)[number]

export const jobVerdictLabels: Record<JobVerdict, string> = {
  applied: "Applied",
  ignored: "Ignore",
  unfit: "Not a fit",
}

/** How a marked posting is labelled once marked. */
export const jobVerdictStates: Record<JobVerdict, string> = {
  applied: "Applied",
  ignored: "Ignored",
  unfit: "Not a fit",
}

export type JobMark = { verdict: JobVerdict; note: string }

/** `null` takes the verdict back. */
export const JobVerdictSchema = z.object({
  verdict: z.enum(jobVerdicts).nullable(),
  note: z.string().trim().max(200).default(""),
})

/** Choosing the verdict a posting already has takes it back. */
export const nextVerdict = (
  current: JobVerdict | undefined,
  chosen: JobVerdict
): JobVerdict | null => (current === chosen ? null : chosen)

/** A marked posting as later searches learn from it. `vector` is null when it was embedded by another model. */
export type VerdictFeedback = {
  verdict: Exclude<JobVerdict, "ignored">
  title: string
  company: string
  note: string
  vector: number[] | null
}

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

/** A step that failed while the work went on with less. Each is stored with the step's error message. */
export type WarningCode =
  "claims-unchecked" | "ats-missing" | "requirements-missing" | "score-missing"
export type Warnings = Partial<Record<WarningCode, string>>

/** Undefined when none is left, so a record with no warnings stores no field. */
export const someWarnings = (warnings: Warnings) =>
  Object.keys(warnings).length ? warnings : undefined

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

export const AtsKeywordsSchema = z.object({
  keywords: z
    .array(
      z.object({
        term: z.string(),
        aliases: z
          .array(z.string())
          .describe(
            "Other spellings or abbreviations of the same term, e.g. JS for JavaScript, Postgres for PostgreSQL; never a broader word, such as Workflows for Long-running workflows"
          ),
        kind: z.enum([
          "skill",
          "tool",
          "certification",
          "title",
          "domain",
          "soft",
        ]),
        importance: z.enum(["must", "nice"]),
        quote: z
          .string()
          .describe(
            "The posting's own words this keyword comes from, copied exactly, under 15 words"
          ),
      })
    )
    .describe(
      "10 to 25 terms a keyword-matching ATS would screen for, in the posting's own spelling"
    ),
})
export type AtsKeyword = z.infer<typeof AtsKeywordsSchema>["keywords"][number]

export type ResumeSection =
  "header" | "summary" | "skills" | "experience" | "projects" | "education"

/** How the printed resume PDF reads to a keyword-matching ATS. Computed from the PDF's own text, not the draft. */
export type AtsReport = {
  /** 0 to 100. */
  score: number
  /** The score with every keyword the profile supports on the page. Reports from before it was added lack it. */
  ceiling?: number
  /**
   * `quote` is the posting's words the keyword came from, so you can see why it counts. `sections` is where the
   * PDF names it. `work` is set on a must-have no experience bullet or project names yet: the fact that shows it
   * in work, which an edit can write into the resume. Reports from before sections were added lack both.
   */
  matched: {
    term: string
    importance: "must" | "nice"
    quote?: string
    sections?: ResumeSection[]
    work?: string
  }[]
  /**
   * `inProfile` means the knowledge base has it, so a revision could add it truthfully. `support` is the fact that
   * shows it when the profile names the work in other words, such as Redux Toolkit for state management. `points`
   * is what it costs.
   */
  missing: {
    term: string
    importance: "must" | "nice"
    inProfile: boolean
    support?: string
    points?: number
    quote?: string
  }[]
  checks: { id: string; label: string; ok: boolean; detail: string }[]
  scoredAt: string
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

/** Whether a posting's link still leads to an open job. "unknown" (blocked, timed out) never counts as closed. */
export type PostingCheck = {
  status: "open" | "closed" | "unknown"
  reason: string
  checkedAt: string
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

export type FactSnapshot = Pick<
  Chunk,
  "kind" | "title" | "header" | "text" | "status" | "note"
>

/** One entry in a fact's history. Nothing is overwritten without a trace. */
export type FactEvent = {
  id: number
  chunkId: string
  action: "added" | "updated" | "retired"
  source: string
  reason: string
  before: FactSnapshot | null
  after: FactSnapshot | null
  /** The fact's title at the time, or its id if it never had one. */
  title: string
  createdAt: string
}

export type ChangeSummary = {
  added: string[]
  updated: string[]
  retired: string[]
  unchanged: number
  /** Facts whose text changed and were embedded again; everything else kept its vector. */
  embedded: number
  /** Older facts a new one contradicts, now marked as conflicts. */
  conflicts: { id: string; with: string; note: string }[]
  /** The history entries this change wrote, so each one can be shown and undone. */
  eventIds: number[]
}
