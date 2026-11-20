import { beforeEach, expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import * as http from "@/lib/jobs/http"
import { listSearches } from "@/lib/jobs/searches"
import { ingest } from "@/lib/knowledge/ingest"
import { runSkill } from "@/lib/skills"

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

const job = (id: number, company: string, description: string) => ({
  id,
  url: `https://remotive.com/jobs/${id}`,
  title: "Frontend Engineer",
  company_name: company,
  publication_date: "2026-11-01T09:00:00",
  candidate_required_location: "Worldwide",
  description,
})

function answerRemotive() {
  vi.spyOn(http, "getJson").mockImplementation(async (url: string) => {
    if (!url.startsWith("https://remotive.com")) throw new Error("HTTP 503")
    return {
      jobs: [
        job(1, "Legacy Shop", "Maintain PHP templates and WordPress plugins for our storefront."),
        job(2, "Quillstack", "Own our React design system and mentor engineers in TypeScript."),
      ],
    } as never
  })
}

const context = { unattended: false }
const find = (input: object) => runSkill("find_jobs", input, context)
const pick = () => runSkill("pick_jobs", { search: "Frontend" }, context)

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate searches, jobs, documents cascade")
  answerRemotive()
})

test("a first search is saved by name, stores what it finds and names the boards that failed", async () => {
  const result = await find({ search: "Frontend", titles: ["Frontend Engineer"] })
  expect(result).toMatchObject({
    kind: "find_jobs",
    search: "Frontend",
    titles: ["Frontend Engineer"],
    found: 2,
    fresh: 2,
  })
  expect(result.kind === "find_jobs" && result.failed.map((board) => board.source).sort()).toEqual([
    "arbeitnow",
    "himalayas",
    "jobicy",
    "remoteok",
  ])
  expect((await listSearches()).map((search) => search.name)).toEqual(["Frontend"])
})

test("running the same search again finds the same postings and adds no duplicates", async () => {
  await find({ search: "Frontend", titles: ["Frontend Engineer"] })
  expect(await find({ search: "frontend" })).toMatchObject({ found: 2, fresh: 0 })
  const [{ count }] = await query<{ count: string }>("select count(*) from matches")
  expect(count).toBe("2")
})

test("matches are ranked by how close each posting is to the user's facts", async () => {
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.txt",
    content: "resume",
    facts: [
      "Led the React design system at Ledgerly",
      "Mentored engineers and wrote TypeScript at Ledgerly",
    ],
  })
  await find({ search: "Frontend", titles: ["Frontend Engineer"] })

  const result = await pick()

  expect(result).toMatchObject({ kind: "pick_jobs", search: "Frontend", ranked: true })
  const companies = result.kind === "pick_jobs" && result.matches.map((match) => match.company)
  expect(companies).toEqual(["Quillstack", "Legacy Shop"])
})

test("a posting that names the user's own skills and tools ranks above one that names others", async () => {
  vi.spyOn(http, "getJson").mockImplementation(async (url: string) => {
    if (!url.startsWith("https://remotive.com")) throw new Error("HTTP 503")
    return {
      jobs: [
        job(
          3,
          "Gridwell",
          "Built interfaces at Ledgerly scale with Angular, Vue, Svelte and Ember.",
        ),
        job(4, "Quillstack", "Ship React and TypeScript."),
      ],
    } as never
  })
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.txt",
    content: "resume",
    facts: ["Built React interfaces with TypeScript at Ledgerly"],
  })
  await find({ search: "Frontend", titles: ["Frontend Engineer"] })

  const result = await pick()

  const companies = result.kind === "pick_jobs" && result.matches.map((match) => match.company)
  expect(companies).toEqual(["Quillstack", "Gridwell"])
})

test.each([
  ["no skill or tool", "Cared for ICU patients on night shifts at Mercy General"],
  ["only a soft skill", "Cared for ICU patients and briefed stakeholders at Mercy General"],
])("a user with %s on the profile map keeps the rank of likeness alone", async (_, fact) => {
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.txt",
    content: "resume",
    facts: [fact],
  })
  await find({ search: "Frontend", titles: ["Frontend Engineer"] })
  await pick()

  const rows = await query<{ rank: number; likeness: number }>(
    `select j.rank::float8 as rank, (select avg(1 - (c.embedding <=> j.embedding))
              from chunks c where c.retired_at is null)::real::float8 as likeness
     from jobs j`,
  )
  expect(rows).toHaveLength(2)
  for (const row of rows) expect(row.rank).toBeCloseTo(row.likeness, 5)
})

test("with no facts yet the matches are listed but not ranked", async () => {
  await find({ search: "Frontend", titles: ["Frontend Engineer"] })
  const result = await pick()
  expect(result).toMatchObject({ ranked: false })
  expect(result.kind === "pick_jobs" && result.matches).toHaveLength(2)
})

test("a search that does not exist is refused with what to do", async () => {
  await expect(find({ search: "Backend" })).rejects.toThrow("Give the job titles to start one.")
  await expect(runSkill("pick_jobs", { search: "Backend" }, context)).rejects.toThrow(
    'There is no search called "Backend".',
  )
})
