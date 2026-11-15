import { query } from "@/lib/db/client"

import { collections as allCollections, type Collection } from "./collections"
import { names, routableNodes } from "./map"
import { retrieve, type Fact } from "./retrieve"

// The pool the map's facts are ordered against, as #85 measured it. retrieve orders its candidates the same way
// at any limit, so its first few here are exactly what it returns when asked for a few.
const pool = 80
// What a fact the search did not find sorts as, after every one it did.
const unranked = 999

/** The facts of the nodes a text names, those named by the most of them first, then by the search's order. */
async function mapFacts(text: string, order: Fact[], collections: readonly Collection[]) {
  const count = new Map<string, number>()
  for (const node of await routableNodes())
    if (node.spellings.some((spelling) => names(text, spelling)))
      for (const id of node.factIds) count.set(id, (count.get(id) ?? 0) + 1)
  const rank = new Map(order.map((fact, at) => [fact.id, at]))
  const unfound = [...count.keys()].filter((id) => !rank.has(id))
  const read = unfound.length
    ? await query<Omit<Fact, "source"> & { name: string; origin: string }>(
        `select c.id, c.text, c.collection, d.name, d.origin, c.entry_id as "entryId", 0::float8 as score
         from chunks c join documents d on d.id = c.document_id
         where c.id = any($1) and c.retired_at is null and c.collection = any($2)`,
        [unfound, collections],
      )
    : []
  const known = new Map([
    ...order.map((fact) => [fact.id, fact] as const),
    ...read.map(
      ({ name, origin, ...fact }) => [fact.id, { ...fact, source: { name, origin } }] as const,
    ),
  ])
  return [...count.keys()]
    .filter((id) => known.has(id))
    .sort(
      (a, b) =>
        count.get(b)! - count.get(a)! ||
        (rank.get(a) ?? unranked) - (rank.get(b) ?? unranked) ||
        a.localeCompare(b),
    )
    .map((id) => known.get(id)!)
}

/**
 * The facts for a text: first those of the profile map's nodes the text names, then the search's own, up to the
 * limit. A text that names no node gets what `retrieve` gives it. Only the search reads the first 2,000
 * characters; the map is matched against the whole text.
 */
export async function route(
  text: string,
  options: { collections?: readonly Collection[]; limit?: number } = {},
): Promise<Fact[]> {
  const collections = options.collections ?? allCollections
  const order = await retrieve(text.slice(0, 2000), { limit: pool, collections })
  // A map that cannot be read must not leave a reply without facts, so the search's stand alone.
  const first = await mapFacts(text, order, collections).catch((error) => {
    console.error("The profile map could not be read:", error)
    return []
  })
  const seen = new Set(first.map((fact) => fact.id))
  return [...first, ...order.filter((fact) => !seen.has(fact.id))].slice(0, options.limit ?? 8)
}
