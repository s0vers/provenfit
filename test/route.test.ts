import { beforeEach, expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import { addFact } from "@/lib/knowledge/facts"
import { ingest } from "@/lib/knowledge/ingest"
import { refreshMap, setHidden } from "@/lib/knowledge/map"
import { retrieve } from "@/lib/knowledge/retrieve"
import { recall, route } from "@/lib/knowledge/route"
import { callTool } from "@/lib/tools"

vi.mock("@/lib/knowledge/embed", () => {
  const dimensions = 768
  const position = (word: string) =>
    [...word].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) % dimensions, 7)
  const embed = async (texts: string[]) =>
    texts.map((text) => {
      const vector = new Array<number>(dimensions).fill(0)
      for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) vector[position(word)] += 1
      const length = Math.hypot(...vector) || 1
      return vector.map((value) => value / length)
    })
  return { dimensions, embed }
})

beforeEach(async () => {
  await query("truncate documents, map_names, map_nodes, map_build cascade")
  vi.restoreAllMocks()
})

const billing = "Built the billing service in Go with PostgreSQL"
const indexes = "Tuned slow PostgreSQL indexes for the reports"
const cli = "Wrote the deploy CLI in Go"
const quill = "Built quill-ui, a component library"
const docs = "quill-ui ships its docs with Storybook"

async function store() {
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "resume",
    facts: [
      billing,
      indexes,
      cli,
      "Led a team of four engineers through two launches",
      "Mentored three engineers on code review",
      "Ran weekly planning with the product team",
    ],
  })
  await ingest({
    collection: "github",
    origin: "github",
    name: "someone/quill-ui",
    content: "readme",
    facts: [quill, docs],
  })
}

const texts = async (facts: Promise<{ text: string }[]>) => (await facts).map((fact) => fact.text)
const same = async (text: string, limit = 6) =>
  expect(await route(text, { limit })).toEqual(await retrieve(text, { limit }))

test("with an empty map, routing gives what the search gives", async () => {
  await store()
  await same("my Go and PostgreSQL work")
})

test("a text that names no node gets what the search gives", async () => {
  await store()
  await refreshMap()
  await same("should I upgrade")
  await same("Go ahead")
  await same("ok go ahead")
  await same("react to this")
  await same("tell me about my team")
})

test("the facts of the nodes a text names come first, those more of them name ahead", async () => {
  await store()
  await addFact("Planned my work and my week with the team")
  await refreshMap()
  const text = "my golang and Postgres work"
  const searched = await texts(retrieve(text, { limit: 80 }))
  expect(searched[0]).toBe("Planned my work and my week with the team")
  const routed = await texts(route(text, { limit: 6 }))
  const named = searched.filter((one) => one === indexes || one === cli)
  expect(routed).toEqual(
    [billing, ...named, ...searched.filter((one) => ![billing, ...named].includes(one))].slice(
      0,
      6,
    ),
  )
})

test("a spelling, a common word written as a name, and a repository route to their nodes", async () => {
  await store()
  await refreshMap()
  for (const text of ["have I used Postgres?", "any pg work"])
    expect((await texts(route(text, { limit: 2 }))).sort()).toEqual([billing, indexes].sort())
  for (const text of ["I wrote it in Go", "my golang work"])
    expect((await texts(route(text, { limit: 2 }))).sort()).toEqual([billing, cli].sort())
  for (const text of ["what is quill-ui", "tell me about someone/quill-ui"])
    expect((await texts(route(text, { limit: 2 }))).sort()).toEqual([docs, quill].sort())
})

test("a hidden node is never matched, though its facts are still found by the search", async () => {
  await store()
  await refreshMap()
  await setHidden("tool:postgresql", true)
  await same("any pg work")
  expect(await texts(route("Tuned slow indexes", { limit: 1 }))).toEqual([indexes])
})

test("the map's facts keep to the collections asked for", async () => {
  await store()
  await refreshMap()
  const routed = await route("what is quill-ui", { limit: 3, collections: ["resume"] })
  expect(routed.map((fact) => fact.collection)).toEqual(["resume", "resume", "resume"])
  expect(routed).toEqual(await retrieve("what is quill-ui", { limit: 3, collections: ["resume"] }))
})

test("a named fact the search did not find is read with its document", async () => {
  await ingest({
    collection: "other",
    origin: "you",
    name: "Added by you",
    content: "pg",
    facts: ["Tuned pg indexes"],
  })
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "filler",
    facts: Array.from({ length: 45 }, (_, at) => `Experience with release ${at}`),
  })
  await refreshMap()
  expect(await texts(retrieve("Postgres experience", { limit: 80 }))).not.toContain(
    "Tuned pg indexes",
  )
  const [first] = await route("Postgres experience", { limit: 1 })
  expect(first).toMatchObject({
    text: "Tuned pg indexes",
    collection: "other",
    source: { name: "Added by you", origin: "you" },
  })
})

test("when the map cannot be read, routing gives what the search gives", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  await store()
  await refreshMap()
  await query("alter table map_node_facts rename to map_node_facts_away")
  try {
    await same("my Go and PostgreSQL work")
  } finally {
    await query("alter table map_node_facts_away rename to map_node_facts")
  }
})

test("recall opens a node by any of its names, its facts closest to the question first", async () => {
  await store()
  await refreshMap()
  expect(await recall("Postgres", "slow reports")).toMatchObject({
    node: "PostgreSQL",
    facts: [{ text: indexes }, { text: billing }],
  })
  expect((await recall("pg", "billing", { limit: 1 }))?.facts.map((fact) => fact.text)).toEqual([
    billing,
  ])
})

test("recall finds nothing for a name no node has, or a hidden node", async () => {
  await store()
  await refreshMap()
  expect(await recall("Fortran", "anything")).toBeNull()
  await setHidden("tool:postgresql", true)
  expect(await recall("PostgreSQL", "anything")).toBeNull()
})

test("the retrieve tool opens a node when given one, and searches when no node has that name", async () => {
  await store()
  await refreshMap()
  const opened = await callTool("retrieve", { question: "work", node: "golang" })
  expect(opened).toMatchObject({ node: "Go" })
  expect(opened.facts.map((fact) => fact.text).sort()).toEqual([billing, cli].sort())
  const searched = await callTool("retrieve", { question: "work", node: "Fortran", limit: 3 })
  expect(searched).not.toHaveProperty("node")
  expect(searched.facts.map((fact) => fact.id)).toEqual(
    (await retrieve("work", { limit: 3 })).map((fact) => fact.id),
  )
})
