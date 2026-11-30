import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

import { expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import { ingest } from "@/lib/knowledge/ingest"
import { addSuggestedSpelling, refreshMap } from "@/lib/knowledge/map"
import { recall, route } from "@/lib/knowledge/route"
import { lookUp, markLater, markUsed } from "@/lib/knowledge/use"
import { learnFromUse } from "@/lib/learning/from-use"
import { decideLearning, listLearnings } from "@/lib/learning/learnings"

import { limits, profileNames, readProfile, type Case, type Kind, type Profile } from "./fixtures"

vi.mock("@/lib/knowledge/embed", async () => {
  const { env, pipeline } = await import("@huggingface/transformers")
  env.cacheDir = path.join(process.cwd(), ".cache", "models")
  const prefix = { document: "search_document: ", query: "search_query: " }
  const model = pipeline("feature-extraction", "nomic-ai/nomic-embed-text-v1.5", {
    dtype: "q8",
    session_options: { intraOpNumThreads: 4, interOpNumThreads: 1 },
  })
  return {
    dimensions: 768,
    embed: async (texts: string[], as: "document" | "query") => {
      const loaded = await model
      const vectors: number[][] = []
      for (const text of texts) {
        const output = await loaded([prefix[as] + text], { pooling: "mean", normalize: true })
        vectors.push(...(output.tolist() as number[][]))
      }
      return vectors
    },
  }
})

const resultsDir = path.join(import.meta.dirname, "..", "..", ".retrieval", "results")
const kinds: Kind[] = ["chat", "requirement", "writer"]
const round = (value: number) => Math.round(value * 1000) / 10

async function load(profile: Profile) {
  const tables = await query<{ name: string }>(
    "select tablename as name from pg_tables where schemaname = 'public' and tablename <> 'migrations'",
  )
  await query(`truncate ${tables.map((table) => table.name).join(", ")} cascade`)
  const documents = [...new Set(profile.facts.map((fact) => fact.document))]
  for (const document of documents) {
    const texts = profile.facts.filter((fact) => fact.document === document).map((f) => f.text)
    await ingest({
      collection: "resume",
      origin: "upload",
      name: document,
      content: `${document}\n${texts.join("\n")}`,
      facts: texts,
    })
  }
  const stored = await query<{ id: string; text: string }>("select id, text from chunks")
  const chunkOf = new Map(stored.map((row) => [row.text, row.id]))
  const fixtureOf = new Map(
    profile.facts.map((fact) => [chunkOf.get(fact.text)!, profile.same(fact.id)]),
  )
  await refreshMap()
  const subjects = new Map<string, string>()
  for (const subject of new Set(profile.cases.map((one) => one.subject))) {
    const [row] = await query<{ id: string }>(
      "insert into threads (kind, title) values ('general', $1) returning id",
      [subject],
    )
    subjects.set(subject, row.id)
  }
  return {
    toFixture: (ids: string[]) => ids.map((one) => fixtureOf.get(one) ?? one),
    toChunks: (ids: string[]) =>
      profile.facts
        .filter((fact) => ids.includes(profile.same(fact.id)))
        .map((fact) => chunkOf.get(fact.text)!),
    thread: (subject: string) => subjects.get(subject)!,
  }
}

async function nodesOf(factIds: string[]) {
  const rows = await query<{ key: string }>(
    `select distinct f.node_key as key from map_node_facts f join map_nodes n on n.key = f.node_key
     where f.fact_id = any($1) and not n.hidden and n.kind in ('skill', 'tool', 'project', 'certification')`,
    [factIds],
  )
  return rows.map((row) => row.key)
}

async function nodesHolding(factIds: string[]) {
  const rows = await query<{ name: string }>(
    `select distinct n.name from map_node_facts f join map_nodes n on n.key = f.node_key
     where f.fact_id = any($1) and not n.hidden order by n.name`,
    [factIds],
  )
  return rows.map((row) => row.name)
}

type Sent = Map<string, string[]>

const sentFor = async (cases: Case[], toFixture: (ids: string[]) => string[]) => {
  const sent: Sent = new Map()
  for (const one of cases)
    sent.set(
      one.key,
      toFixture((await route(one.question, { limit: limits[one.kind] })).map((fact) => fact.id)),
    )
  return sent
}

function coverage(cases: Case[], sent: Sent) {
  let found = 0
  let needed = 0
  for (const one of cases) {
    const got = new Set(sent.get(one.key))
    found += one.needed.filter((fact) => got.has(fact)).length
    needed += one.needed.length
  }
  return {
    cases: cases.filter((one) => one.needed.length).length,
    needed,
    share: needed ? round(found / needed) : null,
  }
}

const topTenth = (counts: Map<string, number>, facts: number) =>
  new Set(
    [...counts]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, Math.ceil(facts / 10))
      .map(([fact]) => fact),
  )

const shareOn = (counts: Map<string, number>, on: Set<string>) => {
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0)
  const landed = [...counts].reduce((sum, [fact, count]) => sum + (on.has(fact) ? count : 0), 0)
  return { total, share: total ? round(landed / total) : null }
}

async function measure(profile: Profile) {
  const { toFixture, toChunks, thread } = await load(profile)
  const learn = profile.cases.filter((one) => one.half === "learn")
  const held = profile.cases.filter((one) => one.half === "held")

  const learnNodes = new Set<string>()
  for (const one of learn)
    for (const key of await nodesOf(toChunks(one.needed))) learnNodes.add(key)
  const about = new Map<string, "other" | "none" | "same">()
  for (const one of held) {
    const keys = await nodesOf(toChunks(one.needed))
    about.set(
      one.key,
      !keys.length ? "none" : keys.some((key) => learnNodes.has(key)) ? "same" : "other",
    )
  }

  const before = await sentFor(profile.cases, toFixture)

  const cited = new Map<string, number>()
  for (const one of learn) {
    if (one.kind === "writer") continue
    const looked = await lookUp(one.kind, one.question, {
      limit: limits[one.kind],
      threadId: thread(one.subject),
    })
    const sent = new Set(toFixture(looked.facts.map((fact) => fact.id)))
    const used = one.needed.filter((fact) => sent.has(fact))
    for (const fact of used) cited.set(fact, (cited.get(fact) ?? 0) + 1)
    await markUsed(looked.id, toChunks(used))
    if (one.kind === "chat")
      for (const name of await nodesHolding(toChunks(one.needed.filter((fact) => !sent.has(fact)))))
        await markLater(
          looked.id,
          ((await recall(name, one.question)) ?? { facts: [] }).facts.map((fact) => fact.id),
        )
  }
  await learnFromUse()
  const proposed = (await listLearnings()).filter((one) => one.kind === "retrieval")
  for (const one of proposed) await decideLearning(one.id, true)
  const suggested = await query<{ key: string; phrase: string }>(
    "select node_key as key, phrase from spelling_suggestions where state = 'suggested'",
  )
  for (const one of suggested) await addSuggestedSpelling(one.key, one.phrase)

  const after = await sentFor(profile.cases, toFixture)

  const boosted = new Set(toFixture(proposed.flatMap((one) => one.factIds)))
  const moves = new Map<string, number>()
  for (const one of held)
    for (const fact of after.get(one.key)!)
      if (boosted.has(fact) && !before.get(one.key)!.includes(fact))
        moves.set(fact, (moves.get(fact) ?? 0) + 1)

  const table: Record<string, unknown> = {}
  for (const kind of kinds) {
    const of = (wanted: (one: Case) => boolean) =>
      held.filter((one) => one.kind === kind && wanted(one))
    const pair = (cases: Case[]) => ({
      before: coverage(cases, before),
      after: coverage(cases, after),
    })
    table[kind] = {
      learnt: pair(learn.filter((one) => one.kind === kind)),
      held: pair(of(() => true)),
      otherNodes: pair(of((one) => about.get(one.key) === "other")),
      noNode: pair(of((one) => about.get(one.key) === "none")),
      sameNodes: pair(of((one) => about.get(one.key) === "same")),
    }
  }
  return {
    profile: profile.name,
    facts: profile.facts.length,
    learnCases: learn.length,
    heldCases: held.length,
    learnings: proposed.map((one) => one.statement),
    spellings: suggested.map((one) => `${one.key}: ${one.phrase}`),
    coverage: table,
    boostMovesOnTopCited: shareOn(moves, topTenth(cited, profile.facts.length)),
    citationsOnTopCited: shareOn(cited, topTenth(cited, profile.facts.length)),
  }
}

test("what learning from use changes on later turns it did not learn from", async () => {
  const results = []
  for (const name of profileNames()) {
    const started = performance.now()
    const result = await measure(readProfile(name))
    results.push({ ...result, seconds: Math.round((performance.now() - started) / 1000) })
    console.log(JSON.stringify(results.at(-1), null, 2))
  }
  mkdirSync(resultsDir, { recursive: true })
  writeFileSync(path.join(resultsDir, "use.json"), JSON.stringify(results, null, 2))
  expect(results).toHaveLength(profileNames().length)
})
