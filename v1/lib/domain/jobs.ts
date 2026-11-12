import { z } from "zod"

export const sourceIds = [
  "web",
  "companies",
  "remotive",
  "himalayas",
  "jobicy",
  "remoteok",
  "arbeitnow",
  "bdjobs",
  "adzuna",
] as const
export type SourceId = (typeof sourceIds)[number]

/** Where a posting came from: a search source, or pasted in by the candidate. Pasted is never searched. */
type PostingOrigin = SourceId | "pasted"

/**
 * Each board's terms ask for a visible link back to it; the UI renders `homepage` next to every posting. An
 * `optIn` board is searched only when the candidate ticks it. A `creditEach` board asks for its link on every
 * posting wherever one is shown, not only on the open posting.
 */
export const sourceInfo: Record<
  PostingOrigin,
  { label: string; homepage: string; optIn?: true; creditEach?: true }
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
  adzuna: {
    label: "Adzuna",
    homepage: "https://www.adzuna.com",
    // It searches with the key each candidate registers, on a free tier meant for trying the API.
    optIn: true,
    creditEach: true,
  },
  web: { label: "Web search", homepage: "" },
  companies: { label: "Company job boards", homepage: "" },
  pasted: { label: "Added by you", homepage: "" },
}

/** The link that credits a posting's source. Adzuna asks for the site of the ad's own country, which its link names. */
export function sourceLink({
  source,
  url,
}: Pick<JobPosting, "source" | "url">) {
  const { homepage } = sourceInfo[source]
  if (source !== "adzuna" || !URL.canParse(url)) return homepage
  const { host } = new URL(url)
  return /^(?:www\.)?adzuna\.[a-z.]+$/i.test(host)
    ? `https://${host}`
    : homepage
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

/** Whether a posting's link still leads to an open job. "unknown" (blocked, timed out) never counts as closed. */
export type PostingCheck = {
  status: "open" | "closed" | "unknown"
  reason: string
  checkedAt: string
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
