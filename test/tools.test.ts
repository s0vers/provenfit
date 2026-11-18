import { readFileSync } from "node:fs"

import { beforeEach, expect, test, vi } from "vitest"

import { z } from "zod"

import { query } from "@/lib/db/client"
import { readBase } from "@/lib/knowledge/entries"
import { ingest } from "@/lib/knowledge/ingest"
import { skills } from "@/lib/skills"
import { callTool, tools, UnknownTool } from "@/lib/tools"
import * as page from "@/lib/web/page"

// The same stand-in for the embedding model as the knowledge tests: one position per word.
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

const fixture = (name: string) => readFileSync(`test/fixtures/${name}`, "utf8")
const serve = (html: string) =>
  vi
    .spyOn(page, "fetchHtml")
    .mockResolvedValue({ url: new URL("https://example.com/jobs/1"), html })

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate documents cascade")
})

test("every tool is registered under its own name with a description for the model", () => {
  for (const [name, tool] of Object.entries(tools)) {
    expect(tool.name).toBe(name)
    expect(tool.description.length).toBeGreaterThan(40)
  }
})

test("a job is named by its id alone: no skill or tool that takes a job also takes a search", () => {
  const takers = [...Object.values(tools), ...Object.values(skills)]
    .map((one) => ({
      name: one.name,
      keys: Object.keys(z.toJSONSchema(one.input).properties ?? {}),
    }))
    .filter((one) => one.keys.includes("jobId"))
  expect(takers.map((one) => one.name).sort()).toEqual([
    "ats_check",
    "build_cv",
    "build_resume",
    "interview_prep",
    "learn_from_feedback",
    "make_pdf",
    "review_job",
    "track_application",
    "write_cover_letter",
  ])
  for (const taker of takers) expect(taker.keys).not.toContain("search")
})

test("an unknown tool and a wrong input are refused before anything runs", async () => {
  const fetchHtml = serve("<p>never read</p>")
  await expect(callTool("delete_everything", {})).rejects.toThrow(UnknownTool)
  await expect(callTool("fetch_page", { link: "https://example.com" })).rejects.toThrow()
  expect(fetchHtml).not.toHaveBeenCalled()
})

test("fetch_page returns the page's readable text and its final address", async () => {
  serve("<nav>Menu</nav><h1>Platform Engineer</h1><p>Run the platform.</p>")
  expect(await callTool("fetch_page", { url: "https://example.com/short" })).toEqual({
    url: "https://example.com/jobs/1",
    text: "## Platform Engineer\nRun the platform.",
  })
})

test("scrape reads a posting from structured data, even in @graph with raw line breaks", async () => {
  serve(fixture("graph-page.html"))
  const { posting, closed } = await callTool("scrape", { url: "https://example.com/jobs/1" })
  expect(closed).toBe(false)
  expect(posting).toMatchObject({
    title: "Platform Engineer",
    company: "Example Co",
    location: "Remote (Canada, United States)",
    remote: true,
    salary: "USD 75 an hour",
  })
  expect(posting?.description).toMatch(/^You will run the platform/)
  expect(posting?.description).toContain("- Five years running Kubernetes")
})

test("scrape returns no posting for a page that declares none, and says when one has closed", async () => {
  serve(fixture("airbnb-gh-jid.html"))
  expect((await callTool("scrape", { url: "https://example.com/jobs/1" })).posting).toBeNull()

  serve(
    fixture("graph-page.html").replace(
      '"title":"Platform Engineer",',
      '"title":"Platform Engineer","validThrough":"2020-01-01",',
    ),
  )
  expect((await callTool("scrape", { url: "https://example.com/jobs/1" })).closed).toBe(true)
})

test("ingest and retrieve work through the registry", async () => {
  expect(
    await callTool("ingest", {
      collection: "other",
      origin: "chat",
      name: "Chat answer",
      content: "I used GraphQL at Ledgerly for two years",
      facts: ["Used GraphQL at Ledgerly for two years"],
    }),
  ).toEqual({ added: 1, duplicate: false })

  const { facts } = await callTool("retrieve", { question: "GraphQL", collections: ["other"] })
  expect(facts[0]).toMatchObject({
    text: "Used GraphQL at Ledgerly for two years",
    collection: "other",
    source: { name: "Chat answer", origin: "chat" },
  })
  await expect(
    callTool("retrieve", { question: "x", collections: ["secrets" as never] }),
  ).rejects.toThrow()
})

test("edit_entry changes an entry named as the user names it, moves a fact, and hides it from the writer", async () => {
  const header = { organisation: "", place: "", starts: "", ends: "", link: "" }
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "a resume",
    facts: [],
    entries: [
      {
        ...header,
        kind: "role",
        title: "Developer",
        organisation: "Brightline Labs",
        facts: ["Built ERP modules for retail clients", "Wrote Parish Inbox, a mail client"],
      },
      { ...header, kind: "project", title: "Parish Inbox", facts: [] },
    ],
  })

  expect(
    await callTool("edit_entry", {
      entry: "developer at brightline labs",
      title: "Full-Stack Developer",
      starts: "Oct 2023",
      move: { fact: "Wrote Parish Inbox, a mail client", to: "Parish Inbox" },
    }),
  ).toEqual({ entry: "developer at brightline labs", changed: ["title", "starts", "moved"] })
  const [role, project] = await readBase()
  expect(role).toMatchObject({ title: "Full-Stack Developer", starts: "Oct 2023" })
  expect(project.facts.map((fact) => fact.text)).toEqual(["Wrote Parish Inbox, a mail client"])

  await callTool("edit_entry", { entry: "Parish Inbox", hidden: true })
  expect((await readBase()).map((entry) => entry.title)).toEqual(["Full-Stack Developer"])
  await expect(callTool("edit_entry", { entry: "Ledgerly" })).rejects.toThrow(
    "Your resume has nothing called Ledgerly.",
  )
})
