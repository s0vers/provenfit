import { query } from "@/lib/db/client"
import { names, routableNodes } from "@/lib/knowledge/map"

import { dot, limits, type Case, type Fact, type Half, type Kind } from "./cases"
import { bulk, type Candidate } from "./models"

export const pool = 40
export const deepest = 80
const target = 0.95
export const kinds = ["chat", "requirement", "writer"] as const

export const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const round = (value: number) => Math.round(value * 1000) / 10

export async function byWords(question: string, facts: Fact[]) {
  const rows = await query<{ id: string }>(
    `with words as (
       select nullif(replace(plainto_tsquery('english', $1)::text, '&', '|'), '')::tsquery as q
     ),
     facts as (
       select id, to_tsvector('english', text) as search from unnest($2::text[], $3::text[]) as f(id, text)
     )
     select id from facts, words
     where search @@ words.q
     order by ts_rank_cd(search, words.q) desc, id
     limit $4`,
    [question, facts.map((fact) => fact.id), facts.map((fact) => fact.text), pool],
  )
  return rows.map((row) => row.id)
}

export function fuse(meaning: string[], words: string[]) {
  const score = new Map<string, number>()
  const add = (ids: string[]) =>
    ids.forEach((id, at) => score.set(id, (score.get(id) ?? 0) + 1 / (60 + at + 1)))
  add(meaning)
  add(words)
  return [...score.entries()]
    .sort((a, b) => b[1] - a[1] || byId(a[0], b[0]))
    .slice(0, deepest)
    .map(([id]) => id)
}

export function meaningOrder(
  queryVector: number[],
  facts: Fact[],
  vectors: Record<string, number[]>,
) {
  return facts
    .map((fact) => ({ id: fact.id, likeness: dot(queryVector, vectors[fact.id]) }))
    .sort((a, b) => b.likeness - a.likeness || byId(a.id, b.id))
    .slice(0, pool)
    .map((fact) => fact.id)
}

export async function mapFirst(text: string, order: string[]) {
  const count = new Map<string, number>()
  for (const node of await routableNodes())
    if (node.spellings.some((spelling) => names(text, spelling)))
      for (const id of node.factIds) count.set(id, (count.get(id) ?? 0) + 1)
  const rank = new Map(order.map((id, at) => [id, at]))
  const first = [...count.keys()].sort(
    (a, b) =>
      count.get(b)! - count.get(a)! || (rank.get(a) ?? 999) - (rank.get(b) ?? 999) || byId(a, b),
  )
  const seen = new Set(first)
  return [...first, ...order.filter((id) => !seen.has(id))]
}

export type Ranked = { case: Case; ids: string[]; scores?: number[] }
export type Same = (id: string) => string

function coverage(ranked: Ranked[], same: Same, k: number) {
  let found = 0
  let needed = 0
  for (const { case: item, ids } of ranked) {
    const sent = new Set(ids.slice(0, k).map(same))
    found += item.needed.filter((id) => sent.has(id)).length
    needed += item.needed.length
  }
  return needed ? found / needed : 1
}

const needing = (items: Ranked[]) => items.filter((item) => item.case.needed.length)

export function summary(ranked: Ranked[], same: Same, kind: Kind) {
  const some = needing(ranked)
  const curve = Array.from({ length: deepest }, (_, at) => coverage(some, same, at + 1))
  const fewest = curve.findIndex((share) => share >= target)
  return {
    cases: some.length,
    fewestFor95: fewest < 0 ? null : fewest + 1,
    atLimit: round(curve[limits[kind] - 1]),
    best: round(curve[deepest - 1]),
  }
}

const kept = (items: Ranked[], floor: number, cap: number) =>
  items.map((item) => ({
    ...item,
    ids: item.ids.filter((_, at) => item.scores![at] >= floor).slice(0, cap),
  }))

function fitFloor(fit: Ranked[], same: Same, cap: number) {
  const floors = [...new Set(fit.flatMap((item) => item.scores!))].sort((a, b) => b - a)
  const goal = Math.min(target, coverage(needing(fit), same, cap) - 0.01)
  return floors.find((value) => coverage(needing(kept(fit, value, cap)), same, cap) >= goal) ?? 0
}

function underFloor(items: Ranked[], same: Same, floor: number, cap: number) {
  const cut = kept(items, floor, cap)
  const empty = (list: Ranked[]) =>
    list.length ? round(list.filter((item) => !item.ids.length).length / list.length) : null
  return {
    coverage: round(coverage(needing(cut), same, cap)),
    uncut: round(coverage(needing(items), same, cap)),
    meanSent:
      Math.round((cut.reduce((sum, item) => sum + item.ids.length, 0) / cut.length) * 10) / 10,
    nothingWhenNoneNeeded: empty(cut.filter((item) => !item.case.needed.length)),
    nothingWhenSomeNeeded: empty(needing(cut)),
  }
}

export async function queryVectors(candidate: Candidate, cases: Case[]) {
  const embed = candidate.on(bulk)
  const vectors: Record<string, number[]> = {}
  for (const item of cases) [vectors[item.key]] = await embed([item.question], "query")
  return vectors
}

export type ByProfile = Record<string, Ranked[]>

export function pooledCutoff(
  byProfile: ByProfile,
  sameOf: Map<string, Same>,
  kind: Kind,
  cap: number,
) {
  const of = (profile: string, half: Half) =>
    byProfile[profile].filter((item) => item.case.kind === kind && item.case.half === half)
  const pooledFit = Object.keys(byProfile).flatMap((profile) =>
    of(profile, "fit").map((item) => ({
      ...item,
      ids: item.ids.map(
        (id) => `${profile}
${id}`,
      ),
      case: {
        ...item.case,
        needed: item.case.needed.map(
          (id) => `${profile}
${sameOf.get(profile)!(id)}`,
        ),
      },
    })),
  )
  const floor = fitFloor(pooledFit, (id) => id, cap)
  return {
    cap,
    floor: Math.round(floor * 10000) / 10000,
    held: Object.fromEntries(
      Object.keys(byProfile).map((profile) => [
        profile,
        underFloor(of(profile, "held"), sameOf.get(profile)!, floor, cap),
      ]),
    ),
  }
}
