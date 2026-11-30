import type { Posting } from "../posting"
import { arbeitnow } from "./arbeitnow"
import { companies } from "./companies"
import { himalayas } from "./himalayas"
import { jobicy } from "./jobicy"
import { remoteok } from "./remoteok"
import { remotive } from "./remotive"
import type { JobQuery } from "./shared"

export const sources = { arbeitnow, companies, himalayas, jobicy, remoteok, remotive } as const

export type SourceId = keyof typeof sources
export const sourceIds = Object.keys(sources) as [SourceId, ...SourceId[]]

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

export const pageCheckedSources = sourceIds.flatMap((id) => {
  const source = sources[id]
  return source.pageOf ? [{ id, pageOf: source.pageOf }] : []
})

export async function searchSources(query: JobQuery, chosen: readonly SourceId[] = sourceIds) {
  const settled = await Promise.allSettled(chosen.map((id) => sources[id].search(query)))
  const postings: Posting[] = []
  const failed: { source: SourceId; reason: string }[] = []
  settled.forEach((result, index) => {
    if (result.status === "rejected")
      return failed.push({ source: chosen[index], reason: reasonFor(result.reason) })
    postings.push(...result.value)
  })
  return { postings, failed }
}
