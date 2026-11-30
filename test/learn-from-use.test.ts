import { beforeEach, expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import { ingest } from "@/lib/knowledge/ingest"
import { addSuggestedSpelling, dismissSpelling, nodeCards, refreshMap } from "@/lib/knowledge/map"
import { route } from "@/lib/knowledge/route"
import { learnFromUse, phrasesOf, proposeBoosts, suggestSpellings } from "@/lib/learning/from-use"
import {
  activeLearnings,
  decideLearning,
  deleteLearning,
  listLearnings,
  proposeLearning,
  setLearningEnabled,
} from "@/lib/learning/learnings"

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

const estate = "Ran the ECS and RDS estate for the payments platform"
const others = [
  "Mentored three engineers on code review",
  "Wrote the onboarding guide for new hires",
  "Planned the quarterly roadmap with product",
]
let ids: Record<string, string>

beforeEach(async () => {
  await query(
    "truncate documents, learnings, retrievals, threads, map_names, map_nodes, map_build, spelling_suggestions cascade",
  )
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "resume",
    facts: [estate, ...others],
  })
  ids = Object.fromEntries(
    (await query<{ id: string; text: string }>("select id, text from chunks")).map((one) => [
      one.text,
      one.id,
    ]),
  )
})

async function used(text: string, sent: string[], helped: string[], subject: string) {
  const [{ id }] = await query<{ id: string }>(
    `insert into retrievals (site, text, found, sent, used, thread_id)
     values ('requirement', $1, $2, $3, $4,
             (select id from threads where title = $5))
     returning id`,
    [text, sent.map((one) => ids[one]), sent.length, helped.map((one) => ids[one]), subject],
  )
  return id
}

async function subjects(...names: string[]) {
  for (const name of names)
    await query("insert into threads (kind, title) values ('general', $1)", [name])
}

test("a phrase is its content words and the pairs beside each other, without filler", () => {
  expect(phrasesOf("5+ years of experience with cloud infrastructure").sort()).toEqual(
    ["cloud", "cloud infrastructure", "infrastructure"].sort(),
  )
})

test("a fact that proved a phrase twice and then was not sent for it is proposed for that phrase", async () => {
  await subjects("one", "two", "three")
  await used("Cloud infrastructure", [estate, others[0]], [estate], "one")
  await used("Strong cloud infrastructure skills", [estate], [estate], "two")
  await used("Cloud infrastructure at scale", [others[1], others[2]], [], "three")

  expect(await proposeBoosts()).toBe(1)

  const [learning] = await listLearnings()
  expect(learning).toMatchObject({
    kind: "retrieval",
    state: "proposed",
    direction: "prefer",
    terms: ["cloud infrastructure"],
    factIds: [ids[estate]],
    facts: [estate],
    statement: `Offer "${estate}" when a message mentions "cloud infrastructure"`,
  })
  expect(await proposeBoosts()).toBe(0)
})

test("nothing is proposed for a fact that was always sent, or one sent as often without use", async () => {
  await subjects("one", "two", "three", "four", "five")
  await used("Cloud infrastructure", [estate], [estate], "one")
  await used("Cloud infrastructure", [estate], [estate], "two")
  expect(await proposeBoosts()).toBe(0)

  await used("Cloud infrastructure", [estate], [], "three")
  await used("Cloud infrastructure", [estate], [], "four")
  await used("Cloud infrastructure", [others[0]], [], "five")
  expect(await proposeBoosts()).toBe(0)
})

test("an accepted learning puts its fact first for a text that mentions its words, at most half the facts", async () => {
  await subjects("one", "two", "three")
  await used("Cloud infrastructure", [estate], [estate], "one")
  await used("Cloud infrastructure", [estate], [estate], "two")
  await used("Cloud infrastructure", [others[0]], [], "three")
  await proposeBoosts()
  const [{ id }] = await listLearnings()
  const text = "Do they want cloud infrastructure work"
  const before = await route(text, { limit: 1 })

  await decideLearning(id, true)
  expect((await route(text, { limit: 1 })).map((fact) => fact.text)).toEqual([estate])
  expect((await route(text, { limit: 3 })).map((fact) => fact.text)[0]).toBe(estate)
  expect(await route("planning the roadmap", { limit: 2 })).not.toContainEqual(
    expect.objectContaining({ text: estate, score: 0 }),
  )
  expect(await activeLearnings()).toEqual([])

  await setLearningEnabled(id, false)
  expect(await route(text, { limit: 1 })).toEqual(before)
})

test("a declined learning never acts and is not proposed again", async () => {
  await subjects("one", "two", "three")
  await used("Cloud infrastructure", [estate], [estate], "one")
  await used("Cloud infrastructure", [estate], [estate], "two")
  await used("Cloud infrastructure", [others[0]], [], "three")
  await proposeBoosts()
  const [{ id }] = await listLearnings()
  const text = "cloud infrastructure"
  const before = await route(text, { limit: 1 })
  await decideLearning(id, false)
  expect(await route(text, { limit: 1 })).toEqual(before)
  expect(await proposeBoosts()).toBe(0)
})

const kube = [
  "Ran Kubernetes clusters for the payments platform",
  "Moved the batch jobs onto Kubernetes",
]

async function withKubernetes() {
  await ingest({
    collection: "other",
    origin: "you",
    name: "Added by you",
    content: "kube",
    facts: kube,
  })
  ids = Object.fromEntries(
    (await query<{ id: string; text: string }>("select id, text from chunks")).map((one) => [
      one.text,
      one.id,
    ]),
  )
  await refreshMap()
}

test("a phrase proved again and again by one node's facts is suggested as its spelling", async () => {
  await withKubernetes()
  await subjects("one", "two", "three")
  await used("Container orchestration", [kube[0], estate], [kube[0]], "one")
  await used("Container orchestration at scale", [kube[1]], [kube[1]], "two")
  await used("Production container orchestration", [kube[0], kube[1]], [kube[0], kube[1]], "three")

  expect(await suggestSpellings()).toContainEqual({
    nodeKey: "tool:kubernetes",
    phrase: "container orchestration",
    support: 3,
  })
  await learnFromUse()
  expect(await listLearnings()).toEqual([])

  const [card] = await nodeCards("tool:kubernetes")
  expect(card.suggested).toContainEqual({ phrase: "container orchestration", support: 3 })
  expect(await addSuggestedSpelling("tool:kubernetes", "container orchestration")).toEqual({
    ok: true,
  })
  const [added] = await nodeCards("tool:kubernetes")
  expect(added.spellings).toContain("container orchestration")
  expect(added.suggested.map((one) => one.phrase)).not.toContain("container orchestration")
  expect((await suggestSpellings()).map((one) => one.phrase)).not.toContain(
    "container orchestration",
  )
})

test("a phrase proved by facts of different nodes, or by only two jobs, is not suggested", async () => {
  await withKubernetes()
  await subjects("one", "two", "three")
  await used("Platform reliability", [kube[0]], [kube[0]], "one")
  await used("Platform reliability", [estate], [estate], "two")
  await used("Container orchestration", [kube[0]], [kube[0]], "one")
  await used("Container orchestration", [kube[1]], [kube[1]], "two")
  const phrases = (await suggestSpellings()).map((one) => one.phrase)
  expect(phrases).not.toContain("platform reliability")
  expect(phrases).not.toContain("container orchestration")
})

test("a dismissed spelling is not suggested again, and a node shows the boosts of its facts", async () => {
  await withKubernetes()
  await subjects("one", "two", "three")
  for (const subject of ["one", "two", "three"])
    await used("Container orchestration", [kube[0]], [kube[0]], subject)
  await suggestSpellings()
  await dismissSpelling("tool:kubernetes", "container orchestration")
  await suggestSpellings()
  expect((await nodeCards("tool:kubernetes"))[0].suggested).toEqual([])

  await proposeLearning(
    {
      kind: "retrieval",
      statement: "Offer the clusters when a message mentions fleet",
      direction: "prefer",
      terms: ["fleet"],
      factIds: [ids[kube[0]]],
    },
    null,
  )
  expect((await nodeCards("tool:kubernetes"))[0].boosts).toMatchObject([
    {
      statement: "Offer the clusters when a message mentions fleet",
      state: "proposed",
      enabled: true,
    },
  ])
})

test("a deleted retrieval learning is not proposed again from the use it was learned from", async () => {
  await subjects("one", "two", "three", "four")
  await used("Cloud infrastructure", [estate], [estate], "one")
  await used("Cloud infrastructure", [estate], [estate], "two")
  await used("Cloud infrastructure", [others[0]], [], "three")
  await used("Mentoring", [others[0]], [others[0]], "four")
  await proposeBoosts()
  const [{ id }] = await listLearnings()

  await deleteLearning(id)

  expect(await proposeBoosts()).toBe(0)
  expect(await listLearnings()).toEqual([])
  const kept = await query<{ used: string[] }>(
    "select used::text[] as used from retrievals order by text, used",
  )
  expect(kept.flatMap((row) => row.used)).toEqual([ids[others[0]]])
})

test("proposals that run at once propose a fact once", async () => {
  await subjects("one", "two", "three")
  await used("Cloud infrastructure", [estate], [estate], "one")
  await used("Cloud infrastructure", [estate], [estate], "two")
  await used("Cloud infrastructure", [others[0]], [], "three")

  const made = await Promise.all([proposeBoosts(), proposeBoosts(), proposeBoosts()])

  expect(await listLearnings()).toHaveLength(1)
  expect(made.reduce((sum, one) => sum + one, 0)).toBe(1)
})
