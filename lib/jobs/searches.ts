import { z } from "zod"

import { query } from "@/lib/db/client"

import { sourceIds } from "./sources"

/** What a named search looks for. It is stored with the search, so the daily run repeats it exactly. */
export const criteria = z.object({
  titles: z.array(z.string().min(1)).min(1).max(12),
  // Empty for a search that only holds postings the user added by hand.
  sources: z.array(z.enum(sourceIds)),
  country: z.string().min(1).optional(),
})
export type Criteria = z.infer<typeof criteria>

export type Search = { id: string; name: string; criteria: Criteria }

// The resume template a search starts with. The writers offer the others when they are built.
const firstTemplate = "classic"

const fromRow = (row: { id: string; name: string; criteria: unknown }): Search => ({
  id: row.id,
  name: row.name,
  criteria: criteria.parse(row.criteria),
})

export async function findSearch(name: string): Promise<Search | null> {
  const [row] = await query<{ id: string; name: string; criteria: unknown }>(
    "select id, name, criteria from searches where lower(name) = lower($1)",
    [name.trim()],
  )
  return row ? fromRow(row) : null
}

export async function listSearches(): Promise<Search[]> {
  const rows = await query<{ id: string; name: string; criteria: unknown }>(
    "select id, name, criteria from searches order by created_at",
  )
  return rows.map(fromRow)
}

/** Makes a named search, or replaces the criteria of the one that already has that name. */
export async function saveSearch(name: string, wanted: Criteria): Promise<Search> {
  const [row] = await query<{ id: string; name: string; criteria: unknown }>(
    `insert into searches (name, criteria, template) values ($1, $2, $3)
     on conflict (name) do update set criteria = excluded.criteria
     returning id, name, criteria`,
    [name.trim(), JSON.stringify(criteria.parse(wanted)), firstTemplate],
  )
  return fromRow(row)
}
