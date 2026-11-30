import { query } from "@/lib/db/client"
import { mentioner } from "@/lib/jobs/terms"
import { activeBoosts } from "@/lib/learning/learnings"

import { collections as allCollections, type Collection } from "./collections"
import { keyNamed, namer, routableNodes } from "./map"
import { retrieve, type Fact } from "./retrieve"

const pool = 80
const unranked = 999

async function readFacts(ids: string[], collections: readonly Collection[]): Promise<Fact[]> {
  if (!ids.length) return []
  const rows = await query<Omit<Fact, "source"> & { name: string; origin: string }>(
    `select c.id, c.text, c.collection, d.name, d.origin, c.entry_id as "entryId", 0::float8 as score
     from chunks c join documents d on d.id = c.document_id
     where c.id = any($1) and c.retired_at is null and c.collection = any($2)`,
    [ids, collections],
  )
  return rows.map(({ name, origin, ...fact }) => ({ ...fact, source: { name, origin } }))
}

async function mapFacts(text: string, order: Fact[], collections: readonly Collection[]) {
  const count = new Map<string, number>()
  const named = namer(text)
  for (const node of await routableNodes())
    if (node.spellings.some(named))
      for (const id of node.factIds) count.set(id, (count.get(id) ?? 0) + 1)
  const rank = new Map(order.map((fact, at) => [fact.id, at]))
  const unfound = [...count.keys()].filter((id) => !rank.has(id))
  const read = await readFacts(unfound, collections)
  const known = new Map([...order, ...read].map((fact) => [fact.id, fact] as const))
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

async function boostedFacts(text: string, collections: readonly Collection[], room: number) {
  const mentioned = mentioner(text)
  const ids = [
    ...new Set(
      (await activeBoosts())
        .filter((boost) => boost.terms.some(mentioned))
        .flatMap((boost) => boost.factIds),
    ),
  ]
  const read = new Map((await readFacts(ids, collections)).map((fact) => [fact.id, fact]))
  return ids.flatMap((id) => read.get(id) ?? []).slice(0, room)
}

export type RouteOptions = { collections?: readonly Collection[]; limit?: number; depth?: number }

export async function route(text: string, options: RouteOptions = {}): Promise<Fact[]> {
  const collections = options.collections ?? allCollections
  const limit = options.limit ?? 8
  const order = await retrieve(text.slice(0, 2000), { limit: pool, collections })
  const [boosted, named] = await Promise.all([
    boostedFacts(text, collections, Math.ceil(limit / 2)).catch((error) => {
      console.error("The retrieval learnings could not be read:", error)
      return []
    }),
    mapFacts(text, order, collections).catch((error) => {
      console.error("The profile map could not be read:", error)
      return []
    }),
  ])
  const seen = new Set<string>()
  return [...named, ...boosted, ...order]
    .filter((fact) => !seen.has(fact.id) && seen.add(fact.id))
    .slice(0, options.depth ?? limit)
}

export async function recall(
  name: string,
  question: string,
  options: { collections?: readonly Collection[]; limit?: number } = {},
): Promise<{ node: string; facts: Fact[] } | null> {
  const key = await keyNamed(name)
  const [node] = key
    ? await query<{ name: string; factIds: string[] }>(
        `select n.name, array_agg(f.fact_id::text) as "factIds"
         from map_nodes n join map_node_facts f on f.node_key = n.key
         where n.key = $1 and not n.hidden group by n.key`,
        [key],
      )
    : []
  if (!node) return null
  const collections = options.collections ?? allCollections
  const [facts, order] = await Promise.all([
    readFacts(node.factIds, collections),
    retrieve(question, { limit: pool, collections }),
  ])
  const rank = new Map(order.map((fact, at) => [fact.id, at]))
  const ranked = facts.sort(
    (a, b) =>
      (rank.get(a.id) ?? unranked) - (rank.get(b.id) ?? unranked) || a.id.localeCompare(b.id),
  )
  return { node: node.name, facts: ranked.slice(0, options.limit ?? 8) }
}
