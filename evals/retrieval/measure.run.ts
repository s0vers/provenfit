import { expect, test } from "vitest"

import { query } from "@/lib/db/client"
import { retrieve } from "@/lib/knowledge/retrieve"

import { cached, casesOf, factVectors, limits, readProfiles, writeResult, type Half } from "./cases"
import { bulk, candidates, picked, rerankOn, reranker, shipped } from "./models"
import {
  byId,
  byWords,
  deepest,
  fuse,
  kinds,
  mapFirst,
  meaningOrder,
  pool,
  pooledCutoff,
  queryVectors,
  summary,
  type Ranked,
  type Same,
} from "./rank"

async function tiedAtCut(question: string) {
  const ranks = await query<{ rank: number }>(
    `with words as (
       select nullif(replace(plainto_tsquery('english', $1)::text, '&', '|'), '')::tsquery as q
     )
     select ts_rank_cd(search, words.q) as rank from chunks, words
     where retired_at is null and search @@ words.q
     order by rank desc`,
    [question],
  )
  return ranks.length > pool && ranks[pool - 1].rank === ranks[pool].rank
}

test("fused from the stored vectors, the user's list holds the facts retrieve's holds", async () => {
  const user = (await readProfiles()).find((profile) => profile.name === "user")
  if (!user) return
  const { cases } = casesOf(user)
  const stored = await query<{ id: string; embedding: string }>(
    "select id, embedding::text as embedding from chunks where retired_at is null",
  )
  const vectors = Object.fromEntries(stored.map((row) => [row.id, JSON.parse(row.embedding)]))
  const mismatched: string[] = []
  const tied: string[] = []
  for (const item of cases) {
    if (await tiedAtCut(item.question)) {
      tied.push(item.key)
      continue
    }
    const [queryVector] = await candidates[0].on(shipped)([item.question], "query")
    const ours = fuse(
      meaningOrder(queryVector, user.facts, vectors),
      await byWords(item.question, user.facts),
    )
    const theirs = (await retrieve(item.question, { limit: deepest })).map((fact) => fact.id)
    if ([...ours].sort().join() !== [...theirs].sort().join()) mismatched.push(item.key)
  }
  console.log({ tied: tied.length, mismatched: mismatched.length, of: cases.length })
  expect(mismatched).toEqual([])
})

test("needed facts against facts sent, for each profile and model, reranked and cut", async () => {
  const profiles = await readProfiles()
  const ranked: Record<string, Record<string, Ranked[]>> = {}
  const sameOf = new Map<string, Same>()

  for (const profile of profiles) {
    const { cases, one } = casesOf(profile)
    sameOf.set(profile.name, one)
    const words = new Map<string, string[]>()
    for (const item of cases) words.set(item.key, await byWords(item.question, profile.facts))
    const fusedBy = new Map<string, Ranked[]>()
    for (const candidate of candidates) {
      const vectors = await factVectors(candidate, profile.name, profile.facts)
      const queries = await queryVectors(candidate, cases)
      fusedBy.set(
        candidate.name,
        cases.map((item) => ({
          case: item,
          ids: fuse(meaningOrder(queries[item.key], profile.facts, vectors), words.get(item.key)!),
        })),
      )
      console.log(`${profile.name}: ${candidate.name} fused`)
    }
    const text = new Map(profile.facts.map((fact) => [fact.id, fact.text]))
    const reranking = picked(reranker.name)
    const scores = await cached(`rerank-${profile.name}.json`, async () => {
      const all: Record<string, Record<string, number>> = {}
      if (!reranking) return all
      for (const [at, item] of cases.entries()) {
        const union = [...new Set([...fusedBy.values()].flatMap((list) => list[at].ids))]
        const values = await rerankOn(bulk)(
          item.question,
          union.map((id) => text.get(id)!),
        )
        all[item.key] = Object.fromEntries(union.map((id, index) => [id, values[index]]))
        if ((at + 1) % 20 === 0)
          console.log(`${profile.name}: reranked ${at + 1} of ${cases.length}`)
      }
      return all
    })
    for (const candidate of candidates) {
      const fused = fusedBy.get(candidate.name)!
      const methods: Record<string, Ranked[]> = { fused }
      if (reranking)
        methods.reranked = fused.map((item) => {
          const scored = item.ids
            .map((id) => ({ id, score: scores[item.case.key][id] }))
            .sort((a, b) => b.score - a.score || byId(a.id, b.id))
          return {
            ...item,
            ids: scored.map((one) => one.id),
            scores: scored.map((one) => one.score),
          }
        })
      if (profile.name === "user")
        methods.routed = await Promise.all(
          fused.map(async (item) => ({
            ...item,
            ids: await mapFirst(item.case.question, item.ids),
          })),
        )
      for (const [method, list] of Object.entries(methods))
        (ranked[`${candidate.name}/${method}`] ??= {})[profile.name] = list
    }
  }

  const coverageReport: Record<string, unknown> = {}
  for (const [configuration, byProfile] of Object.entries(ranked))
    for (const [profile, list] of Object.entries(byProfile))
      for (const kind of kinds)
        for (const half of ["fit", "held"] as Half[])
          coverageReport[`${configuration}/${profile}/${kind}/${half}`] = summary(
            list.filter((item) => item.case.kind === kind && item.case.half === half),
            sameOf.get(profile)!,
            kind,
          )

  const cutoffReport: Record<string, unknown> = {}
  for (const candidate of candidates) {
    const byProfile = ranked[`${candidate.name}/reranked`]
    if (!byProfile) continue
    for (const kind of ["chat", "requirement"] as const)
      for (const [label, cap] of [
        ["alone", deepest],
        ["under-limit", limits[kind]],
      ] as const) {
        cutoffReport[`${candidate.name}/${kind}/${label}`] = pooledCutoff(
          byProfile,
          sameOf,
          kind,
          cap,
        )
      }
  }

  writeResult("measure.json", {
    reranker: reranker.name,
    device: bulk,
    profiles: profiles.map((profile) => ({
      name: profile.name,
      facts: profile.facts.length,
      cases: casesOf(profile).cases.length,
    })),
    coverage: coverageReport,
    cutoff: cutoffReport,
  })
})
