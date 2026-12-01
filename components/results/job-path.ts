import type { Stage } from "@/lib/applications/stages"
import type { Status } from "@/lib/jobs/requirement"

export const jobPath = (jobId: string) => `/jobs/${jobId}`

export const whereOf = (company: string, location: string | null | undefined) =>
  [company || "Company not named", location].filter(Boolean).join(" · ")

export const jobName = (title: string, company: string) =>
  company ? `"${title}" at ${company}` : `"${title}"`

export const trimmedNotice =
  "Trimmed: this job sat under Older or Closed for 90 days with nothing of yours on it, so its posting is no longer kept here."

const utcDayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
})
export const dayOf = (iso: string) => utcDayFormat.format(new Date(iso))

export const isNewSince = (firstSeenAt: string, seenAt: string | null) =>
  seenAt !== null && Date.parse(firstSeenAt) > Date.parse(seenAt)

export type JobRowData = {
  jobId: string
  title: string
  company: string
  location: string
  proof: Status[] | null
  note: string | null
  sourceLabel?: string
  alsoOn?: { label: string; url: string }[]
  stage?: Stage | null
  searches?: string[]
  postedAt?: string
  closed?: boolean
  pinned?: boolean
  unfit?: boolean
  fresh?: boolean
  canApply?: "can" | "cannot" | "unclear" | null
  applyReason?: string | null
  addedAt?: string | null
  addState?: "reviewing" | "failed" | null
}

export const addedBy = (addedAt: string) => `Added by you, ${dayOf(addedAt)}`

export const fromMatch = (match: {
  jobId: string
  title: string
  company: string
  location: string
  source: string
  note: string | null
  proof: Status[] | null
}): JobRowData => ({
  ...match,
  sourceLabel:
    match.source === "pasted"
      ? "Added by you"
      : match.source.charAt(0).toUpperCase() + match.source.slice(1),
})
