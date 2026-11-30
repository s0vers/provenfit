import { beforeEach, expect, test, vi } from "vitest"

import { pool, query } from "@/lib/db/client"
import { rankJobs } from "@/lib/jobs/matches"
import { addFact, changeFact, removeFact } from "@/lib/knowledge/facts"
import { ingest } from "@/lib/knowledge/ingest"
import {
  mergeNode,
  nodeProof,
  readMemory,
  refreshMap,
  renameNode,
  setHidden,
  setSpellings,
} from "@/lib/knowledge/map"
import { afterFactsChanged } from "@/lib/learning/questions"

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
  await query(
    "truncate documents, entries, settings, model_calls, map_names, map_nodes, map_build cascade",
  )
  vi.restoreAllMocks()
})

const resume = (facts: string[], content = facts.join("\n")) =>
  ingest({ collection: "resume", origin: "upload", name: "resume.pdf", content, facts })
const header = { organisation: "", place: "", starts: "", ends: "", link: "" }
const repository = (name: string, facts: string[]) =>
  ingest({
    collection: "github",
    origin: "github",
    name,
    content: facts.join("\n"),
    facts: [],
    entries: [
      {
        ...header,
        kind: "project",
        title: name.split("/")[1],
        link: `https://github.com/${name}`,
        facts,
      },
    ],
  })
const role = (title: string, organisation: string, facts: string[], loose: string[] = []) =>
  ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: [title, ...facts, ...loose].join("\n"),
    facts: loose,
    entries: [{ ...header, kind: "role", title, organisation, facts }],
  })

const idOf = async (text: string) =>
  (
    await query<{ id: string }>("select id from chunks where text = $1 and retired_at is null", [
      text,
    ])
  )[0].id

const stored = () =>
  query<{
    key: string
    name: string
    cluster: string
    spellings: string[]
    gist: string
    hidden: boolean
    facts: string[]
  }>(
    `select n.key, n.name, n.cluster, n.spellings, n.gist, n.hidden,
            array_agg(c.text order by c.text) as facts
     from map_nodes n join map_node_facts f on f.node_key = n.key join chunks c on c.id = f.fact_id
     group by n.key order by n.key`,
  )
const keys = async () => (await stored()).map((node) => node.key)
const nodeOf = async (key: string) => (await stored()).find((node) => node.key === key)
const factsOf = async (key: string) => (await nodeOf(key))?.facts

test("no facts make no nodes", async () => {
  await refreshMap()
  expect(await stored()).toEqual([])
})

test("a build asks no model and makes the same rows each time", async () => {
  await role(
    "Senior Frontend Engineer",
    "Ledgerly",
    ["Wrote the dashboard in React and TypeScript"],
    ["Built the billing service in Go with PostgreSQL and Redis"],
  )
  await refreshMap()
  const first = await stored()
  expect(first.map((node) => node.key)).toEqual([
    "role:senior frontend engineer at ledgerly",
    "tool:go",
    "tool:postgresql",
    "tool:react",
    "tool:redis",
    "tool:typescript",
  ])
  await query("delete from map_build")
  await refreshMap()
  expect(await stored()).toEqual(first)
  const [{ count }] = await query<{ count: string }>("select count(*) from model_calls")
  expect(count).toBe("0")
})

test("a fact added with no budget set is on the map once facts change", async () => {
  await addFact("Ran every service on Kubernetes")
  await afterFactsChanged()
  expect(await factsOf("tool:kubernetes")).toEqual(["Ran every service on Kubernetes"])
})

test("a node whose only fact is removed is left out", async () => {
  await resume(["Ran every service on Kubernetes", "Wrote the dashboard in TypeScript"])
  await rankJobs()
  await removeFact(await idOf("Ran every service on Kubernetes"))
  await rankJobs()
  expect(await keys()).toEqual(["tool:typescript"])
})

test("an edited fact is linked by its new id and not its old one", async () => {
  await resume(["Ran every service on Kubernetes"])
  await rankJobs()
  const old = await idOf("Ran every service on Kubernetes")
  await changeFact(old, "Ran every service on Kubernetes with Helm")
  await rankJobs()
  const linked = await query<{ fact_id: string }>(
    "select fact_id from map_node_facts where node_key = 'tool:kubernetes'",
  )
  expect(linked).toEqual([{ fact_id: await idOf("Ran every service on Kubernetes with Helm") }])
})

test("a common word names its node only with its capital mid-sentence, or in a spelling that is not a word", async () => {
  await resume([
    "Go ahead and react to every review the same day",
    "Rewrote the queue in Go",
    "Kept the golang services small",
    "Moved the site to Next.js",
  ])
  await refreshMap()
  expect(await factsOf("tool:go")).toEqual([
    "Kept the golang services small",
    "Rewrote the queue in Go",
  ])
  expect(await keys()).not.toContain("tool:react")
  expect(await factsOf("tool:next.js")).toEqual(["Moved the site to Next.js"])
})

test("a .js spelling is not named by the plain word before it", async () => {
  await resume(["Mentored three engineers and built charts in D3", "Drew the globe in Three.js"])
  await refreshMap()
  expect(await factsOf("tool:three.js")).toEqual(["Drew the globe in Three.js"])
  expect(await keys()).not.toContain("tool:chart.js")
})

test("a spelling of three words and a plural name their node", async () => {
  await resume(["Hosted it all on Amazon Web Services", "Shipped two progressive web apps"])
  await refreshMap()
  expect(await factsOf("tool:aws")).toEqual(["Hosted it all on Amazon Web Services"])
  expect(await factsOf("tool:pwa")).toEqual(["Shipped two progressive web apps"])
})

test("a repository is a project keyed by owner and name, apart from the term it is named like", async () => {
  await repository("someone/React", ["A small clone of a UI library", "Uses React and Vite"])
  await refreshMap()
  const nodes = await stored()
  expect(nodes.find((node) => node.key === "project:someone/react")).toMatchObject({
    name: "React",
    cluster: "Projects",
    spellings: ["React", "someone/React"],
    facts: ["A small clone of a UI library", "Uses React and Vite"],
  })
  expect(nodes.find((node) => node.key === "tool:react")?.facts).toEqual(["Uses React and Vite"])
})

test("a spoken language is found at the start of a sentence too", async () => {
  await resume(["Fluent in Spanish and Portuguese", "Speaks German at work"])
  await refreshMap()
  expect(await keys()).toEqual(
    expect.arrayContaining(["personal:speaks spanish", "personal:speaks german"]),
  )
})

test("roles come from entries, personal details from their patterns, and every gist is one of the node's facts", async () => {
  await role(
    "Senior Frontend Engineer",
    "Ledgerly",
    ["Built the design system in React"],
    ["6 years of experience building for the web"],
  )
  await refreshMap()
  const nodes = await stored()
  expect(nodes.map((node) => [node.key, node.cluster])).toEqual([
    ["personal:6 years of experience", "About"],
    ["role:senior frontend engineer at ledgerly", "Roles"],
    ["skill:design systems", "Design"],
    ["tool:react", "Frontend"],
  ])
  for (const node of nodes) expect(node.facts).toContain(node.gist)
})

test("a refresh with nothing changed builds nothing, so an import of many documents builds once", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {})
  await repository("someone/one", ["Written in TypeScript"])
  await repository("someone/two", ["Written in Python"])
  await repository("someone/three", ["Written in Rust, mostly"])
  await rankJobs()
  await rankJobs()
  const builds = log.mock.calls.filter(([line]) => String(line).startsWith("Built the profile map"))
  expect(builds).toHaveLength(1)
})

test("two refreshes at once make the same rows as one", async () => {
  await resume(["Built the billing service in Go with PostgreSQL and Redis"])
  await Promise.all([refreshMap(), refreshMap()])
  const together = await stored()
  await query("delete from map_build")
  await refreshMap()
  expect(await stored()).toEqual(together)
})

test("a fact that commits while a build runs is mapped by the next refresh", async () => {
  await resume(["Wrote the dashboard in TypeScript"])
  const writer = await pool.connect()
  try {
    await writer.query("begin")
    await writer.query(
      `with d as (
         insert into documents (collection, origin, name, content_hash)
         values ('other', 'you', 'Added by you', 'late') returning id)
       insert into chunks (document_id, collection, text, embedding)
       select id, 'other', 'Ran every service on Kubernetes',
              ('[' || array_to_string(array_fill(0.03::float8, array[768]), ',') || ']')::vector
       from d`,
    )
    await refreshMap()
    await writer.query("commit")
  } finally {
    writer.release()
  }
  expect(await keys()).toEqual(["tool:typescript"])
  await refreshMap()
  expect(await keys()).toEqual(["tool:kubernetes", "tool:typescript"])
})

test("a build that fails keeps the last map, and ranking goes on", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  await resume(["Wrote the dashboard in TypeScript"])
  await rankJobs()
  await addFact("Ran every service on Kubernetes")
  await query(`create function refuse_map() returns trigger language plpgsql as $$
                 begin raise exception 'refused'; end $$`)
  await query("create trigger refuse_map before insert on map_nodes execute function refuse_map()")
  try {
    await expect(rankJobs()).resolves.toBeUndefined()
    expect(await keys()).toEqual(["tool:typescript"])
  } finally {
    await query("drop function refuse_map cascade")
  }
  await rankJobs()
  expect(await keys()).toEqual(["tool:kubernetes", "tool:typescript"])
})

test("a rename, new spellings and a hide outlast facts being added, changed and removed", async () => {
  await resume([
    "Stored the ledger in PostgreSQL",
    "Cached sessions in Redis",
    "Wrote it in TypeScript",
  ])
  await rankJobs()
  expect(await renameNode("tool:postgresql", "Postgres database")).toEqual({ ok: true })
  expect(await setSpellings("tool:postgresql", ["Postgres", "pg", "Timescale"])).toEqual({
    ok: true,
  })
  expect(await setHidden("tool:redis", true)).toEqual({ ok: true })
  const kept = async () => {
    expect(await nodeOf("tool:postgresql")).toMatchObject({
      name: "Postgres database",
      spellings: ["PostgreSQL", "Postgres", "pg", "Timescale"],
      hidden: false,
    })
    expect(await nodeOf("tool:redis")).toMatchObject({ hidden: true })
  }
  await kept()

  await addFact("Kept metrics in Timescale")
  await afterFactsChanged()
  await kept()
  expect(await factsOf("tool:postgresql")).toEqual([
    "Kept metrics in Timescale",
    "Stored the ledger in PostgreSQL",
  ])
  await changeFact(await idOf("Cached sessions in Redis"), "Cached sessions and queues in Redis")
  await afterFactsChanged()
  await kept()
  await removeFact(await idOf("Wrote it in TypeScript"))
  await afterFactsChanged()
  await kept()
  expect(await keys()).toEqual(["tool:postgresql", "tool:redis"])
})

test("a hidden node keeps its facts, and is shown again", async () => {
  await resume(["Cached sessions in Redis"])
  await rankJobs()
  await setHidden("tool:redis", true)
  expect(await nodeOf("tool:redis")).toMatchObject({
    hidden: true,
    facts: ["Cached sessions in Redis"],
  })
  await setHidden("tool:redis", false)
  expect(await nodeOf("tool:redis")).toMatchObject({ hidden: false })
})

test("a node whose only fact goes comes back with the user's changes when a fact names it again", async () => {
  await resume(["Cached sessions in Redis"])
  await rankJobs()
  await renameNode("tool:redis", "Redis cache")
  await removeFact(await idOf("Cached sessions in Redis"))
  await afterFactsChanged()
  expect(await keys()).toEqual([])
  await addFact("Queued jobs in Redis")
  await afterFactsChanged()
  expect(await nodeOf("tool:redis")).toMatchObject({
    name: "Redis cache",
    facts: ["Queued jobs in Redis"],
  })
})

test("a merge moves a node's facts and spellings onto another, through a chain, and is undone by its name", async () => {
  await resume([
    "Stored the ledger in PostgreSQL",
    "Ran analytics on MySQL",
    "Moved reports to SQLite",
  ])
  await rankJobs()
  expect(await mergeNode("tool:mysql", "tool:sqlite")).toEqual({ ok: true })
  expect(await keys()).toEqual(["tool:postgresql", "tool:sqlite"])
  expect(await mergeNode("tool:sqlite", "tool:postgresql")).toEqual({ ok: true })
  expect(await nodeOf("tool:postgresql")).toMatchObject({
    spellings: ["PostgreSQL", "Postgres", "pg", "SQLite", "MySQL"],
    facts: ["Moved reports to SQLite", "Ran analytics on MySQL", "Stored the ledger in PostgreSQL"],
  })
  expect(await keys()).toEqual(["tool:postgresql"])

  await setSpellings("tool:postgresql", ["Postgres", "pg", "SQLite"])
  expect(await keys()).toEqual(["tool:mysql", "tool:postgresql"])
  expect(await factsOf("tool:mysql")).toEqual(["Ran analytics on MySQL"])
})

test("a common word merged into another node keeps its rule there", async () => {
  await resume(["Go ahead and ship it", "Rewrote the queue in Go", "Wrote the app in Kotlin"])
  await rankJobs()
  await mergeNode("tool:go", "tool:kotlin")
  expect(await factsOf("tool:kotlin")).toEqual([
    "Rewrote the queue in Go",
    "Wrote the app in Kotlin",
  ])
})

test("a taken name, a merge into itself and a node no longer on the map are refused", async () => {
  await resume(["Stored the ledger in PostgreSQL", "Cached sessions in Redis"])
  await rankJobs()
  const taken = { ok: false, reason: "Another node is called that. Merge them instead." }
  expect(await renameNode("tool:redis", "postgres")).toEqual(taken)
  expect(await setSpellings("tool:redis", ["PostgreSQL"])).toEqual(taken)
  await setHidden("tool:postgresql", true)
  expect(await renameNode("tool:redis", "PostgreSQL")).toEqual(taken)
  expect(await mergeNode("tool:redis", "tool:redis")).toMatchObject({ ok: false })
  const gone = { ok: false, reason: "That is no longer on the map." }
  expect(await renameNode("tool:kafka", "Kafka")).toEqual(gone)
  expect(await mergeNode("tool:redis", "tool:kafka")).toEqual(gone)
  expect(await setHidden("tool:kafka", true)).toEqual(gone)
  expect(await setSpellings("tool:kafka", [])).toEqual(gone)
  expect(await nodeOf("tool:redis")).toMatchObject({ name: "Redis", spellings: ["Redis"] })
})

test("a node proves the requirements a job's latest review cites its current facts for, stale or not", async () => {
  await query("truncate jobs cascade")
  await resume(["Stored the ledger in PostgreSQL", "Cached sessions in Redis"])
  const postgres = await idOf("Stored the ledger in PostgreSQL")
  const redis = await idOf("Cached sessions in Redis")
  const cited = (status: string, ...ids: string[]) => ({
    text: "A requirement",
    must: true,
    status,
    reason: "",
    evidence: ids.map((factId) => ({
      factId,
      text: "",
      source: { name: "resume.pdf", origin: "upload" },
    })),
  })
  const job = (n: number, stale: boolean, requirements: unknown[]) =>
    query(
      `insert into jobs (source, external_id, url, title, company, posting, embedding, review, review_stale)
       values ('remotive', $1, 'https://example.com/' || $1, 'Engineer', 'Quillstack', '{}',
               array_fill(0.03::float8, array[768])::vector, $2, $3)`,
      [String(n), { summary: "", requirements }, stale],
    )
  await job(1, true, [cited("proven", postgres), cited("proven", postgres, redis), cited("open")])
  await job(2, false, [cited("proven", redis), cited("missing", postgres)])
  await rankJobs()

  const proofOf = await nodeProof(null)
  expect(proofOf("tool:postgresql")).toEqual({ requirements: 2, jobs: 1 })
  expect(proofOf("tool:redis")).toEqual({ requirements: 2, jobs: 2 })

  await removeFact(redis)
  await rankJobs()
  expect((await nodeProof("tool:redis"))("tool:redis")).toEqual({ requirements: 0, jobs: 0 })
  expect((await nodeProof("tool:postgresql"))("tool:postgresql")).toEqual({
    requirements: 2,
    jobs: 1,
  })
})

test("a role whose facts never say where, and a project with no repository, each hold their facts", async () => {
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "resume",
    facts: [],
    entries: [
      {
        ...header,
        kind: "role",
        title: "Full-Stack Developer",
        organisation: "Brightline Labs",
        facts: ["Delivered 3+ applications across housing and parking", "Built modular REST APIs"],
      },
      {
        ...header,
        kind: "project",
        title: "Parish Inbox",
        facts: ["Primary contributor across nine repositories"],
      },
    ],
  })
  await refreshMap()
  expect(await factsOf("role:full-stack developer at brightline labs")).toEqual([
    "Built modular REST APIs",
    "Delivered 3+ applications across housing and parking",
  ])
  expect(await factsOf("project:parish inbox")).toEqual([
    "Primary contributor across nine repositories",
  ])

  await setHidden("project:parish inbox", true)
  await query("update entries set organisation = 'Next.js' where title = 'Parish Inbox'")
  await refreshMap()
  expect(await nodeOf("project:parish inbox")).toMatchObject({ hidden: true })
})

test("Memory reads its nodes and their cards from one snapshot, while builds change the map", async () => {
  await resume(["Deployed Node.js services with Docker and Kubernetes"])
  await refreshMap()
  let building = true
  const changing = (async () => {
    for (let round = 0; round < 30; round++)
      await Promise.all([
        setHidden("tool:docker", round % 2 === 0),
        setHidden("tool:kubernetes", round % 2 === 1),
      ])
    building = false
  })()
  const consistent: boolean[] = []
  while (building)
    for (const { map, cards } of await Promise.all(Array.from({ length: 6 }, () => readMemory())))
      consistent.push(
        map.nodes.every((node) =>
          cards.some((card) => card.key === node.key && card.hidden === node.hidden),
        ),
      )
  await changing
  expect(consistent.length).toBeGreaterThan(0)
  expect(consistent.every(Boolean)).toBe(true)
})
