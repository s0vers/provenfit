import type { Posting } from "../posting"
import { titleWords } from "../titles"

/** What every source is asked. `country` narrows a board that can filter by where it hires. */
export type JobQuery = { titles: string[]; country?: string }

export type JobSource = { search: (query: JobQuery) => Promise<Posting[]> }

// Keyword boards take one query per request and rate-limit bursts (Jobicy answers 429 at ten), so a few run at once.
const queriesAtOnce = 3

/**
 * Runs one board query per title, skipping titles that would match the same postings, and merges the results.
 * Fails only when every query failed.
 */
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

// A keyword board's later pages match less and less, so this holds a broad title to a few seconds.
const maxPages = 5

/**
 * Reads a paginated board: the first page, then each next one while the last page held an item `wanted` keeps.
 * Every item read is returned; the caller filters.
 */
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

/** Maps a board's items one at a time, so one malformed item is skipped instead of failing the whole board. */
export function mapItems<T>(items: T[], map: (item: T) => Posting): Posting[] {
  return items.flatMap((item) => {
    try {
      return [map(item)]
    } catch {
      return []
    }
  })
}

/** ISO date for a board's timestamp, in seconds or as text, or "" when the board sent nothing usable. */
export const boardDate = (value: string | number | null | undefined) => {
  if (value === null || value === undefined || value === "") return ""
  // A time with no zone is read as UTC, so the same posting gets the same date on every machine.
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
