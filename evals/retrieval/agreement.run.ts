import { expect, test } from "vitest"

import { dot, readProfiles, writeResult } from "./cases"
import { bulk, candidates, rerankOn, reranker, shipped } from "./models"

const floor = 0.99

async function fixedTexts() {
  const fixtures = (await readProfiles()).filter((profile) => profile.name !== "user")
  const facts = fixtures.flatMap((profile) => profile.facts.slice(0, 7).map((fact) => fact.text))
  const asked = fixtures.flatMap((profile) =>
    profile.set.scripts.map((script) => script.turns[0].user),
  )
  return { documents: facts.slice(0, 25), queries: asked.slice(0, 25) }
}

const spearman = (a: number[], b: number[]) => {
  const ranks = (values: number[]) => {
    const order = values.map((value, at) => ({ value, at })).sort((x, y) => x.value - y.value)
    const rank = new Array<number>(values.length)
    order.forEach(({ at }, position) => (rank[at] = position))
    return rank
  }
  const ra = ranks(a)
  const rb = ranks(b)
  const n = a.length
  const squares = ra.reduce((sum, value, at) => sum + (value - rb[at]) ** 2, 0)
  return 1 - (6 * squares) / (n * (n * n - 1))
}

test("the bulk runtime embeds and reranks as the shipped CPU runtime does", async () => {
  if (bulk.device === shipped.device && bulk.dtype === shipped.dtype) return
  const { documents, queries } = await fixedTexts()
  const report: Record<string, unknown> = { bulk, shipped, floor }
  let lowest = 1
  for (const candidate of candidates) {
    const cosines: number[] = []
    for (const [texts, as] of [
      [documents, "document"],
      [queries, "query"],
    ] as const) {
      const cpu = await candidate.on(shipped)(texts, as)
      const gpu = await candidate.on(bulk)(texts, as)
      cpu.forEach((vector, at) => cosines.push(dot(vector, gpu[at])))
    }
    const least = Math.min(...cosines)
    lowest = Math.min(lowest, least)
    report[candidate.name] = { pairs: cosines.length, lowestCosine: least }
  }
  const pairs = queries
    .slice(0, 2)
    .flatMap((question) => documents.map((text) => ({ question, text })))
  const cpuScores: number[] = []
  const gpuScores: number[] = []
  for (const question of queries.slice(0, 2)) {
    cpuScores.push(...(await rerankOn(shipped)(question, documents)))
    gpuScores.push(...(await rerankOn(bulk)(question, documents)))
  }
  report[reranker.name] = {
    pairs: pairs.length,
    largestScoreGap: Math.max(...cpuScores.map((score, at) => Math.abs(score - gpuScores[at]))),
    spearman: spearman(cpuScores, gpuScores),
  }
  writeResult(`agreement-${bulk.device}-${bulk.dtype}.json`, report)
  console.log(JSON.stringify(report, null, 1))
  expect(lowest).toBeGreaterThanOrEqual(floor)
  expect(spearman(cpuScores, gpuScores)).toBeGreaterThanOrEqual(floor)
})
