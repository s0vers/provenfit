import { beforeEach, expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import { ingest } from "@/lib/knowledge/ingest"
import { route } from "@/lib/knowledge/route"
import { phrasesOf, proposeBoosts } from "@/lib/learning/from-use"
import {
  activeLearnings,
  decideLearning,
  listLearnings,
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
    "truncate documents, learnings, retrievals, threads, map_names, map_nodes, map_build cascade",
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
