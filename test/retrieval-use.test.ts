import { beforeEach, expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import { ingest } from "@/lib/knowledge/ingest"
import { route } from "@/lib/knowledge/route"
import { lookUp, markLater, markUsed, retrievalsKept } from "@/lib/knowledge/use"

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
  await query("truncate documents, map_names, map_nodes, map_build, retrievals cascade")
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "resume",
    facts: Array.from({ length: 30 }, (_, at) => `Shipped release ${at} of the billing service`),
  })
})

const row = async (id: string | null) => {
  const [one] = await query<{
    site: string
    text: string
    found: string[]
    sent: number
    used: string[]
    later: string[]
  }>(
    `select site, text, found::text[] as found, sent, used::text[] as used, later::text[] as later
     from retrievals where id = $1`,
    [id],
  )
  return one
}

test("a lookup sends the facts routing gives and records sixteen more it found", async () => {
  const text = "billing service releases"
  const looked = await lookUp("chat", text, { limit: 6 })
  const routed = await route(text, { limit: 22 })
  expect(looked.facts).toEqual(routed.slice(0, 6))
  expect(await row(looked.id)).toEqual({
    site: "chat",
    text,
    found: routed.map((fact) => fact.id),
    sent: 6,
    used: [],
    later: [],
  })
})

test("used keeps what was cited, and later only what reached the model after the sent facts", async () => {
  const looked = await lookUp("chat", "billing service releases", { limit: 2 })
  const recorded = await row(looked.id)
  const [first, second, third] = recorded.found
  await markUsed(looked.id, [first])
  await markUsed(looked.id, [first, second])
  await markLater(looked.id, [second, third])
  expect(await row(looked.id)).toMatchObject({
    used: expect.arrayContaining([first, second]),
    later: [third],
  })
  expect((await row(looked.id)).used).toHaveLength(2)
})

test("only the newest retrievals are kept", async () => {
  await query(
    `insert into retrievals (site, text, found, sent, created_at)
     select 'chat', 'old ' || n, '{}', 0, now() - interval '1 day' + n * interval '1 second'
     from generate_series(1, $1) n`,
    [retrievalsKept],
  )
  const looked = await lookUp("chat", "billing", { limit: 2 })
  const [{ count, oldest }] = await query<{ count: number; oldest: string }>(
    "select count(*)::int as count, min(text) filter (where text like 'old %') as oldest from retrievals",
  )
  expect(count).toBe(retrievalsKept)
  expect(oldest).not.toBe("old 1")
  expect(await row(looked.id)).toBeDefined()
})

test("a lookup that cannot be recorded still sends its facts", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  await query("alter table retrievals rename to retrievals_away")
  try {
    const looked = await lookUp("chat", "billing service releases", { limit: 3 })
    expect(looked).toMatchObject({ id: null })
    expect(looked.facts).toHaveLength(3)
  } finally {
    await query("alter table retrievals_away rename to retrievals")
  }
})
