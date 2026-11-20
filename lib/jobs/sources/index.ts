import type { Posting } from "../posting"
import { arbeitnow } from "./arbeitnow"
import { companies } from "./companies"
import { himalayas } from "./himalayas"
import { jobicy } from "./jobicy"
import { remoteok } from "./remoteok"
import { remotive } from "./remotive"
import { matchesTitle } from "../titles"
import type { JobQuery, JobSource } from "./shared"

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
  return "pageOf" in source && source.pageOf ? [{ id, pageOf: source.pageOf }] : []
})

async function readSource(source: JobSource, query: JobQuery) {
  if (source.listing !== "whole") return { postings: await source.search(query), listed: null }
  const all = await source.read()
  return {
    postings: all.filter((found) => matchesTitle(found.title, query.titles)),
    listed: all.map((found) => found.externalId),
  }
}

export async function searchSources(query: JobQuery, chosen: readonly SourceId[] = sourceIds) {
  const settled = await Promise.allSettled(chosen.map((id) => readSource(sources[id], query)))
  const postings: Posting[] = []
  const failed: { source: SourceId; reason: string }[] = []
  const listings: { source: SourceId; externalIds: string[] }[] = []
  settled.forEach((result, index) => {
    if (result.status === "rejected")
      return failed.push({ source: chosen[index], reason: reasonFor(result.reason) })
    postings.push(...result.value.postings)
    if (result.value.listed)
      listings.push({ source: chosen[index], externalIds: result.value.listed })
  })
  return { postings, failed, listings }
}
