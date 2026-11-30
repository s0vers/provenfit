import { query } from "@/lib/db/client"

import { collections as allCollections, type Collection } from "./collections"
import { namer, routableNodes } from "./map"
import { retrieve, type Fact } from "./retrieve"

const pool = 80
const unranked = 999

async function mapFacts(text: string, order: Fact[], collections: readonly Collection[]) {
  const count = new Map<string, number>()
  const named = namer(text)
  for (const node of await routableNodes())
    if (node.spellings.some(named))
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

export type RouteOptions = { collections?: readonly Collection[]; limit?: number; depth?: number }

export async function route(text: string, options: RouteOptions = {}): Promise<Fact[]> {
  const collections = options.collections ?? allCollections
  const order = await retrieve(text.slice(0, 2000), { limit: pool, collections })
  const first = await mapFacts(text, order, collections).catch((error) => {
    console.error("The profile map could not be read:", error)
    return []
  })
  const seen = new Set(first.map((fact) => fact.id))
  return [...first, ...order.filter((fact) => !seen.has(fact.id))].slice(
    0,
    options.depth ?? options.limit ?? 8,
  )
}
