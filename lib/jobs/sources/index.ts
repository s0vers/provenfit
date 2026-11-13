import type { Posting } from "../posting"
import { arbeitnow } from "./arbeitnow"
import { companies } from "./companies"
import { himalayas } from "./himalayas"
import { jobicy } from "./jobicy"
import { remoteok } from "./remoteok"
import { remotive } from "./remotive"
import type { JobQuery } from "./shared"

/** Every board Provenfit can search, by the name stored with each posting it finds. */
export const sources = { arbeitnow, companies, himalayas, jobicy, remoteok, remotive } as const

export type SourceId = keyof typeof sources
export const sourceIds = Object.keys(sources) as [SourceId, ...SourceId[]]

/** Each board's name as the user sees it, on the Searches page and as where a job came from. */
export const sourceNames: Record<SourceId, string> = {
  arbeitnow: "Arbeitnow",
  companies: "Company boards",
  himalayas: "Himalayas",
  jobicy: "Jobicy",
  remoteok: "Remote OK",
  remotive: "Remotive",
}

const reasonFor = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  return /timeout|aborted/i.test(message)
    ? "The board did not answer within 20 seconds."
    : message.slice(0, 160)
}

/**
 * Asks the chosen boards at once. A board that fails is reported beside the postings the others found, so one
 * board being down never empties a search.
 */
export async function searchSources(query: JobQuery, chosen: readonly SourceId[] = sourceIds) {
  const settled = await Promise.allSettled(chosen.map((id) => sources[id].search(query)))
  const postings: Posting[] = []
  const failed: { source: SourceId; reason: string }[] = []
  settled.forEach((result, index) => {
    if (result.status === "fulfilled") postings.push(...result.value)
    else failed.push({ source: chosen[index], reason: reasonFor(result.reason) })
  })
  return { postings, failed }
}
