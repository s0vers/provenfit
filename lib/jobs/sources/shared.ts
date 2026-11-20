import type { Posting } from "../posting"
import { titleWords } from "../titles"

export type JobQuery = { titles: string[]; country?: string }

export type JobSource =
  | { listing: "whole"; read: () => Promise<Posting[]> }
  | {
      listing: "queried" | "boards"
      search: (query: JobQuery) => Promise<Posting[]>
      pageOf?: (job: { externalId: string; url: string }) => string
    }

const queriesAtOnce = 3

export async function perTitle(titles: string[], searchOne: (title: string) => Promise<Posting[]>) {
  const distinct = [
    ...new Map(titles.map((title) => [titleWords(title).sort().join(" "), title])).values(),
  ]
  const settled: PromiseSettledResult<Posting[]>[] = []
  for (let i = 0; i < distinct.length; i += queriesAtOnce)
    settled.push(...(await Promise.allSettled(distinct.slice(i, i + queriesAtOnce).map(searchOne))))
  const failed = settled.find((result) => result.status === "rejected")
  if (failed && settled.every((result) => result.status === "rejected")) throw failed.reason
  const byId = new Map<string, Posting>()
  for (const result of settled)
    if (result.status === "fulfilled")
      for (const found of result.value) byId.set(found.externalId, found)
  return [...byId.values()]
}

const maxPages = 5

export async function readPages<T>(
  page: (cursor: string | null) => Promise<{ items: T[]; next: string | null }>,
  wanted: (item: T) => boolean,
  limit = maxPages,
) {
  const items: T[] = []
  let cursor: string | null = null
  for (let read = 0; read < limit; read++) {
    const { items: more, next } = await page(cursor)
    items.push(...more)
    if (!next || !more.some(wanted)) break
    cursor = next
  }
  return items
}

export function mapItems<T>(items: T[], map: (item: T) => Posting): Posting[] {
  return items.flatMap((item) => {
    try {
      return [map(item)]
    } catch {
      return []
    }
  })
}

export const boardDate = (value: string | number | null | undefined) => {
  if (value === null || value === undefined || value === "") return ""
  const unzoned =
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/.test(value)
  const date = new Date(
    typeof value === "number" ? value * 1000 : unzoned ? `${value.replace(" ", "T")}Z` : value,
  )
  return Number.isNaN(date.getTime()) ? "" : date.toISOString()
}

export const money = (min?: number | null, max?: number | null, currency = "USD") =>
  min || max
    ? `${currency} ${[min, max]
        .filter(Boolean)
        .map((amount) => Number(amount).toLocaleString("en-US"))
        .join(" to ")}`
    : ""
