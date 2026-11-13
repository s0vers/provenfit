import type { Stage } from "@/lib/applications/stages"
import type { Status } from "@/lib/jobs/requirement"

// What pages drawn on the server need to show a job. It is in a file of its own because a server page cannot call
// into a client component's file.

/** Where a job's own page is, for someone who wants it on a screen of its own. */
export const jobPath = (jobId: string) => `/jobs/${jobId}`

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
})
/** A day as a job row says it, "3 Nov", in UTC so the page drawn on the server and in the browser agree. */
export const dayOf = (iso: string) => dayFormat.format(new Date(iso))

/**
 * What a row shows of a job before it is opened. Each place that lists jobs knows a different amount about
 * them, so everything past the job's name and proof is optional and shown only when given.
 */
export type JobRowData = {
  jobId: string
  title: string
  company: string
  location: string
  proof: Status[] | null
  /** Why its rank was moved, or null. */
  note: string | null
  /** Where it came from, shown until it is reviewed. */
  sourceLabel?: string
  stage?: Stage | null
  /** The searches that found it. */
  searches?: string[]
  postedAt?: string
  closed?: boolean
  /** Given where the row can pin the job: true or false. */
  pinned?: boolean
  /** The user said it is not a fit. */
  unfit?: boolean
}

/** A job as a search's list carries it, with where it came from named as the list names it. */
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
