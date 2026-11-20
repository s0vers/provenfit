import { test } from "vitest"

import { query } from "@/lib/db/client"

import { cached, dot, factVectors, readUserFacts, writeResult } from "./cases"
import { bulk, candidates, type Candidate } from "./models"

const closest = 3
const sample = 400

type Job = { id: string; text: string; rank: number | null }

const readJobs = () =>
  query<Job>(
    `select id, rank,
            left(title || ' at ' || company || '. ' ||
                 coalesce((select string_agg(tag, ', ') from jsonb_array_elements_text(posting->'tags') tag), '') ||
                 E'.\\n' || coalesce(posting->>'description', ''), 2000) as text
     from jobs order by md5(id::text) limit $1`,
    [sample],
  )

const jobVectors = (candidate: Candidate, jobs: Job[]) =>
  cached(`${candidate.name}-jobs-${sample}.json`, async () => {
    const vectors: Record<string, number[]> = {}
    const started = performance.now()
    for (const [at, job] of jobs.entries()) {
      ;[vectors[job.id]] = await candidate.on(bulk)([job.text], "document")
      if ((at + 1) % 100 === 0)
        console.log(
          `${candidate.name}: ${at + 1} of ${jobs.length} jobs in ${Math.round((performance.now() - started) / 1000)} s`,
        )
    }
    return { vectors, msPerJob: (performance.now() - started) / jobs.length }
  })

function rankOrder(scores: Map<string, number>) {
  const order = [...scores.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
  return new Map(order.map(([id], at) => [id, at]))
}

function spearman(a: Map<string, number>, b: Map<string, number>) {
  const ra = rankOrder(a)
  const rb = rankOrder(b)
  const n = ra.size
  let squares = 0
  for (const [id, at] of ra) squares += (at - rb.get(id)!) ** 2
  return 1 - (6 * squares) / (n * (n * n - 1))
}

function overlap(a: Map<string, number>, b: Map<string, number>, top: number) {
  const first = (scores: Map<string, number>) =>
    new Set([...rankOrder(scores).entries()].filter(([, at]) => at < top).map(([id]) => id))
  const fa = first(a)
  return [...first(b)].filter((id) => fa.has(id)).length / top
}

test("each model's base rank of a fixed sample of jobs, against nomic's", async () => {
  const facts = await readUserFacts()
  const jobs = await readJobs()
  const ranks: Record<string, Map<string, number>> = {}
  const msPerJob: Record<string, number> = {}
  for (const candidate of candidates) {
    const factVector = Object.values(await factVectors(candidate, "user", facts))
    const embedded = await jobVectors(candidate, jobs)
    const vectors = embedded.vectors
    msPerJob[candidate.name] = Math.round(embedded.msPerJob)
    ranks[candidate.name] = new Map(
      jobs.map((job) => {
        const likeness = factVector
          .map((fact) => dot(fact, vectors[job.id]))
          .sort((a, b) => b - a)
          .slice(0, closest)
        return [job.id, likeness.reduce((sum, one) => sum + one, 0) / closest]
      }),
    )
  }
  const base = ranks[candidates[0].name]
  const stored = new Map(jobs.map((job) => [job.id, job.rank ?? 0]))
  const agreement = Object.fromEntries(
    Object.entries(ranks).map(([name, scores]) => [
      name,
      {
        spearman: Math.round(spearman(base, scores) * 1000) / 1000,
        top10: overlap(base, scores, 10),
        top40: overlap(base, scores, 40),
        top100: overlap(base, scores, 100),
      },
    ]),
  )
  const result = {
    jobs: jobs.length,
    device: bulk,
    msPerJob,
    storedAgainstNomic: Math.round(spearman(stored, base) * 1000) / 1000,
    agreement,
  }
  writeResult("jobs.json", result)
  console.log(JSON.stringify(result, null, 1))
})
