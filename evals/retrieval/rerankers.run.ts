import { test } from "vitest"

import { cached, casesOf, factVectors, limits, readProfiles, writeResult } from "./cases"
import { candidates, rerankOn, rerankers, shipped, type Reranker, type Runtime } from "./models"
import {
  byId,
  byWords,
  fuse,
  meaningOrder,
  pooledCutoff,
  queryVectors,
  summary,
  type ByProfile,
  type Ranked,
  type Same,
} from "./rank"

const head = 30

const variants: { reranker: Reranker; runtime: Runtime }[] = [
  { reranker: rerankers[0], runtime: shipped },
  { reranker: rerankers[0], runtime: { device: "cpu", dtype: "fp32" } },
  { reranker: rerankers[1], runtime: shipped },
  { reranker: rerankers[2], runtime: shipped },
]

test("each reranker, quantized and whole, over the head of nomic's fused list", async () => {
  const nomic = candidates[0]
  const sameOf = new Map<string, Same>()
  const fusedBy: ByProfile = {}
  const rerankedBy: Record<string, ByProfile> = {}
  for (const profile of await readProfiles()) {
    const { cases: all, one } = casesOf(profile)
    const cases = all.filter((item) => item.kind !== "writer")
    sameOf.set(profile.name, one)
    const vectors = await factVectors(nomic, profile.name, profile.facts)
    const queries = await queryVectors(nomic, cases)
    const text = new Map(profile.facts.map((fact) => [fact.id, fact.text]))
    const fused: Ranked[] = []
    for (const item of cases)
      fused.push({
        case: item,
        ids: fuse(
          meaningOrder(queries[item.key], profile.facts, vectors),
          await byWords(item.question, profile.facts),
        ).slice(0, head),
      })
    fusedBy[profile.name] = fused
    for (const { reranker, runtime } of variants) {
      const name = `${reranker.name}-${runtime.dtype}`
      const scores = await cached(`head-${name}-${profile.name}.json`, async () => {
        const all: Record<string, number[]> = {}
        for (const item of fused)
          all[item.case.key] = await rerankOn(runtime, reranker)(
            item.case.question,
            item.ids.map((id) => text.get(id)!),
          )
        console.log(`${profile.name}: ${name} done`)
        return all
      })
      ;(rerankedBy[name] ??= {})[profile.name] = fused.map((item) => {
        const scored = item.ids
          .map((id, at) => ({ id, score: scores[item.case.key][at] }))
          .sort((a, b) => b.score - a.score || byId(a.id, b.id))
        return { ...item, ids: scored.map((one) => one.id), scores: scored.map((one) => one.score) }
      })
    }
  }

  const atLimit = (byProfile: ByProfile, kind: "chat" | "requirement") =>
    Object.fromEntries(
      Object.entries(byProfile).map(([profile, list]) => [
        profile,
        summary(
          list.filter((item) => item.case.kind === kind && item.case.half === "held"),
          sameOf.get(profile)!,
          kind,
        ).atLimit,
      ]),
    )
  const report: Record<string, unknown> = { head }
  for (const kind of ["chat", "requirement"] as const) {
    report[`fused/${kind}`] = atLimit(fusedBy, kind)
    for (const [name, byProfile] of Object.entries(rerankedBy)) {
      report[`${name}/${kind}`] = atLimit(byProfile, kind)
      report[`${name}/${kind}/cutoff`] = pooledCutoff(byProfile, sameOf, kind, limits[kind])
    }
  }
  writeResult("rerankers.json", report)
  console.log(JSON.stringify(report, null, 1))
})
