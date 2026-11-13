import { z } from "zod"

import { query } from "@/lib/db/client"
import { getSetting } from "@/lib/settings"

import { sourceIds } from "./sources"

/** What a named search looks for. It is stored with the search, so the daily run repeats it exactly. */
export const criteria = z.object({
  titles: z.array(z.string().min(1)).min(1).max(12),
  // Empty for a search that only holds postings the user added by hand.
  sources: z.array(z.enum(sourceIds)),
  country: z.string().min(1).optional(),
})
type Criteria = z.infer<typeof criteria>

export type Search = {
  id: string
  name: string
  criteria: Criteria
  /** Whether the daily run includes it. The user can still run it by asking. */
  daily: boolean
}

// The resume template a search starts with. The writers offer the others when they are built.
const firstTemplate = "classic"

type Row = { id: string; name: string; criteria: unknown; daily: boolean }

const fromRow = (row: Row): Search => ({
  id: row.id,
  name: row.name,
  criteria: criteria.parse(row.criteria),
  daily: row.daily,
})

export async function findSearch(name: string): Promise<Search | null> {
  const [row] = await query<Row>(
    "select id, name, criteria, daily from searches where lower(name) = lower($1)",
    [name.trim()],
  )
  return row ? fromRow(row) : null
}

export async function listSearches(): Promise<Search[]> {
  const rows = await query<Row>(
    "select id, name, criteria, daily from searches order by created_at",
  )
  return rows.map(fromRow)
}

/** Makes a named search, or replaces the criteria of the one that already has that name. */
export async function saveSearch(name: string, wanted: Criteria): Promise<Search> {
  const [row] = await query<Row>(
    `insert into searches (name, criteria, template) values ($1, $2, $3)
     on conflict (name) do update set criteria = excluded.criteria
     returning id, name, criteria, daily`,
    [name.trim(), JSON.stringify(criteria.parse(wanted)), firstTemplate],
  )
  return fromRow(row)
}

/**
 * Whether the daily run has a search to run but cannot, for want of a budget. A search with no boards only holds
 * jobs the user added, so it gives the run nothing to do. Worked out from what is stored, not from a failed run,
 * so it is known before the first morning.
 */
export async function dailySearchNeedsBudget() {
  const [searches, budget] = await Promise.all([listSearches(), getSetting("dailyBudgetUsd")])
  return budget === null && searches.some((one) => one.daily && one.criteria.sources.length > 0)
}

/** Includes a search in the daily run or leaves it out. */
export async function setSearchDaily(id: string, daily: boolean) {
  await query("update searches set daily = $2 where id = $1", [id, daily])
}

/** Deletes a search. Its jobs stay, with their reviews, applications and chats; only the record that it found them goes. */
export async function deleteSearch(id: string) {
  await query("delete from searches where id = $1", [id])
}

/** How many postings each search holds and how many of them are reviewed, by search id. */
export async function searchTotals() {
  const rows = await query<{ search_id: string; matches: number; reviewed: number }>(
    `select m.search_id, count(*)::int as matches, count(j.review)::int as reviewed
     from matches m join jobs j on j.id = m.job_id group by m.search_id`,
  )
  return new Map(rows.map(({ search_id, ...totals }) => [search_id, totals]))
}
