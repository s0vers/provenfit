import { beforeEach, expect, test, vi } from "vitest"

import { pool, query } from "@/lib/db/client"
import { dimensions } from "@/lib/knowledge/embed"
import { addFact, changeFact, listFacts, removeFact } from "@/lib/knowledge/facts"
import {
  overlap,
  placementLock,
  readBase,
  replaceBase,
  restatedBy,
  restating,
} from "@/lib/knowledge/entries"
import { fileUnderEntries, ingest } from "@/lib/knowledge/ingest"
import { retrieve } from "@/lib/knowledge/retrieve"

import * as fixture from "./fixtures/resume-entries"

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

const resume = {
  collection: "resume" as const,
  origin: "upload",
  name: "resume.pdf",
  content: "the whole resume text",
  facts: [
    "Led the design system at Ledgerly for three years",
    "Mentored three mid-level engineers at Ledgerly",
    "Built GraphQL services in TypeScript",
  ],
}

beforeEach(() => query("truncate documents, entries cascade"))

test("a document's facts are stored in its collection with vectors of the schema's size", async () => {
  expect(await ingest(resume)).toMatchObject({ added: 3, duplicate: false })
  const rows = await query<{ collection: string; size: number }>(
    "select collection, vector_dims(embedding) as size from chunks",
  )
  expect(rows).toHaveLength(3)
  expect(rows.every((row) => row.collection === "resume" && row.size === dimensions)).toBe(true)
})

test("the same document is not stored twice", async () => {
  await ingest(resume)
  expect(await ingest({ ...resume, name: "resume (2).pdf" })).toEqual({ added: 0, duplicate: true })
  const [{ count }] = await query<{ count: string }>("select count(*) from chunks")
  expect(count).toBe("3")
})

test("the closest fact comes first, with the document it came from", async () => {
  await ingest(resume)
  const [first] = await retrieve("Who mentored engineers?")
  expect(first.text).toBe("Mentored three mid-level engineers at Ledgerly")
  expect(first.source).toEqual({ name: "resume.pdf", origin: "upload" })
})

test("retrieval can be limited to some collections", async () => {
  await ingest(resume)
  await ingest({
    collection: "github",
    origin: "github",
    name: "quill-ui",
    content: "readme",
    facts: ["quill-ui is a React design system written in TypeScript"],
  })
  const fromGithub = await retrieve("design system", { collections: ["github"] })
  expect(fromGithub.map((fact) => fact.collection)).toEqual(["github"])
  const fromAll = await retrieve("design system")
  expect(new Set(fromAll.map((fact) => fact.collection))).toEqual(new Set(["resume", "github"]))
})

test("a retired fact is not retrieved", async () => {
  await ingest(resume)
  await query("update chunks set retired_at = now() where text like '%GraphQL%'")
  const facts = await retrieve("GraphQL services")
  expect(facts.some((fact) => fact.text.includes("GraphQL"))).toBe(false)
})

test("a reworded fact replaces the old one, which is kept as history", async () => {
  await ingest(resume)
  const old = (await listFacts()).find((fact) => fact.text.includes("GraphQL"))!

  expect(await changeFact(old.id, "Built gRPC services in Go")).toBe(true)

  const facts = await listFacts()
  expect(facts).toHaveLength(3)
  const changed = facts.find((fact) => fact.text === "Built gRPC services in Go")!
  expect(changed.document).toMatchObject({ name: "resume.pdf", origin: "upload" })
  const [history] = await query(
    "select text, retired_at is not null as retired from chunks where id = $1",
    [old.id],
  )
  expect(history).toEqual({ text: "Built GraphQL services in TypeScript", retired: true })
  const [{ replaces }] = await query<{ replaces: string }>(
    "select replaces from chunks where id = $1",
    [changed.id],
  )
  expect(replaces).toBe(old.id)
  expect((await retrieve("gRPC services"))[0].text).toBe("Built gRPC services in Go")
  expect(await changeFact(old.id, "Something else")).toBe(false)
})

test("a removed fact leaves the list, and a fact the user types is stored once", async () => {
  await ingest(resume)
  const [first] = await listFacts()
  expect(await removeFact(first.id)).toBe(true)
  expect(await removeFact(first.id)).toBe(false)
  expect((await listFacts()).map((fact) => fact.id)).not.toContain(first.id)

  expect(await addFact("Speaks Bengali and English")).toMatchObject({ added: 1 })
  expect(await addFact("Speaks Bengali and English")).toMatchObject({ duplicate: true })
  const typed = (await listFacts()).filter((fact) => fact.document.origin === "you")
  expect(typed.map((fact) => [fact.text, fact.collection])).toEqual([
    ["Speaks Bengali and English", "other"],
  ])
})

const header = { organisation: "", place: "", starts: "", ends: "", link: "" }

test("a document's entries are stored in its order, each fact under the entry it was listed under", async () => {
  await ingest({
    ...resume,
    facts: ["Speaks English and Bengali"],
    entries: [
      {
        ...header,
        kind: "role",
        title: "Team Lead",
        organisation: "Typetech-IT",
        starts: "January 2026",
        ends: "Present",
        facts: ["Leads delivery at Typetech-IT"],
      },
      {
        ...header,
        kind: "role",
        title: "Full-Stack Developer",
        organisation: "Typetech-IT",
        facts: ["Built ERP modules at Typetech-IT", "Wrote CI pipelines at Typetech-IT"],
      },
      { ...header, kind: "project", title: "Adventist Inbox", facts: ["Built Adventist Inbox"] },
    ],
  })
  const entries = await query<{ id: string; kind: string; title: string; starts: string }>(
    "select id, kind, title, starts from entries order by position",
  )
  expect(entries.map(({ kind, title, starts }) => [kind, title, starts])).toEqual([
    ["role", "Team Lead", "January 2026"],
    ["role", "Full-Stack Developer", ""],
    ["project", "Adventist Inbox", ""],
  ])
  const facts = await query<{ text: string; entry_id: string | null }>(
    "select text, entry_id from chunks order by text",
  )
  const under = (id: string | null) =>
    facts.filter((fact) => fact.entry_id === id).map((f) => f.text)
  expect(under(entries[0].id)).toEqual(["Leads delivery at Typetech-IT"])
  expect(under(entries[1].id)).toEqual([
    "Built ERP modules at Typetech-IT",
    "Wrote CI pipelines at Typetech-IT",
  ])
  expect(under(entries[2].id)).toEqual(["Built Adventist Inbox"])
  expect(under(null)).toEqual(["Speaks English and Bengali"])
  const [found] = await retrieve("Adventist Inbox")
  expect(found.entryId).toBe(entries[2].id)
  await changeFact(found.id, "Built Adventist Inbox in Next.js")
  const [changed] = await query<{ entry_id: string }>(
    "select entry_id from chunks where text = 'Built Adventist Inbox in Next.js'",
  )
  expect(changed.entry_id).toBe(entries[2].id)
})

test("older facts a resume says again are listed, with a start date that disagrees, and none retired", async () => {
  await ingest({
    collection: "resume",
    origin: "chat",
    name: fixture.site.name,
    content: "site",
    facts: fixture.site.facts,
  })
  await ingest({
    collection: "other",
    origin: "question",
    name: "Your answers",
    content: "answers",
    facts: fixture.gapAnswers,
  })
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "old.pdf",
    content: "old",
    facts: [fixture.flatSkills],
  })
  const stored = await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: fixture.text,
    facts: [],
    entries: fixture.entries,
  })

  const { known, disagrees } = await restatedBy(stored.documentId!, stored.factIds!)

  expect(known.map((fact) => fact.text)).toEqual([...fixture.site.facts, fixture.flatSkills])
  expect(known[0].source).toBe(fixture.site.name)
  expect(disagrees).toEqual([
    `${fixture.site.name} says Full-Stack Developer began Oct 2024; this resume says October 2023.`,
  ])
  const own = fixture.entries.flatMap((entry) => entry.facts)
  for (const fact of fixture.site.facts)
    expect(Math.max(...own.map((one) => overlap(fact, one)))).toBeGreaterThanOrEqual(restating)
  for (const fact of fixture.gapAnswers)
    expect(Math.max(...own.map((one) => overlap(fact, one)))).toBeLessThan(restating)
  for (const [index, fact] of own.entries())
    for (const other of own.slice(index + 1)) expect(overlap(fact, other)).toBeLessThan(restating)
  const [{ count }] = await query<{ count: string }>(
    "select count(*) from chunks where retired_at is not null",
  )
  expect(count).toBe("0")
})

test("a second resume replaces the base, and lists what it no longer says; GitHub keeps its entries", async () => {
  const role = { ...header, kind: "role" as const, title: "Full-Stack Developer" }
  const first = await ingest({
    ...resume,
    content: "first resume",
    facts: [],
    entries: [
      {
        ...role,
        facts: [
          "Built ERP modules for retail clients at Brightline Labs",
          "Ran the weekly release train at Brightline Labs",
        ],
      },
    ],
  })
  await ingest({
    collection: "github",
    origin: "github",
    name: "rowan-ashby/next-i18n-starter",
    content: "repository",
    facts: [],
    entries: [
      {
        ...header,
        kind: "project",
        title: "next-i18n-starter",
        facts: ["Wrote a Next.js starter"],
      },
    ],
  })
  const second = await ingest({
    ...resume,
    content: "second resume",
    facts: [],
    entries: [{ ...role, facts: ["Built ERP modules for retail clients at Brightline Labs."] }],
  })

  const replaced = await replaceBase(second.documentId!)
  const { known, gone } = await restatedBy(second.documentId!, second.factIds!, replaced)

  expect(known.map((fact) => fact.text)).toEqual([
    "Built ERP modules for retail clients at Brightline Labs",
  ])
  expect(gone.map((fact) => fact.text)).toEqual(["Ran the weekly release train at Brightline Labs"])
  const shown = await query<{ title: string; document_id: string; hidden: boolean }>(
    "select title, document_id, hidden from entries order by position",
  )
  expect(
    shown.map(({ document_id, hidden }) => [document_id === first.documentId, hidden]),
  ).toEqual([
    [true, true],
    [false, false],
    [false, false],
  ])
  const [{ count }] = await query<{ count: string }>(
    "select count(*) from chunks where entry_id = any($1)",
    [replaced],
  )
  expect(count).toBe("2")
})

const ownResume = [
  { ...header, kind: "summary" as const, title: "Summary", facts: ["Builds web products"] },
  { ...header, kind: "skills" as const, title: "Frontend", facts: ["React, TypeScript"] },
  { ...header, kind: "role" as const, title: "Engineer", facts: ["Built ERP modules"] },
  { ...header, kind: "project" as const, title: "Parish Inbox", facts: ["Built Parish Inbox"] },
  { ...header, kind: "education" as const, title: "State University", facts: [] },
]
const resumeOf = (content: string) => ({
  ...resume,
  content,
  facts: [],
  entries: ownResume,
})
const repositoryOf = (name: string) => ({
  collection: "github" as const,
  origin: "github",
  name: `rowan-ashby/${name}`,
  content: name,
  facts: [],
  entries: [{ ...header, kind: "project" as const, title: name, facts: [`Built ${name}`] }],
})
const drawnOrder = async () => (await readBase()).map((entry) => `${entry.kind} ${entry.title}`)
const ownWithRepositories = [
  "summary Summary",
  "skills Frontend",
  "role Engineer",
  "project Parish Inbox",
  "project quill-ui",
  "project tide-tables",
  "education State University",
]

test("a repository read after the resume is placed among its projects, before education", async () => {
  await ingest(resumeOf("resume"))
  await ingest(repositoryOf("quill-ui"))
  await ingest(repositoryOf("tide-tables"))
  expect(await drawnOrder()).toEqual(ownWithRepositories)
})

test("a resume read after the repositories keeps its own order, with the repositories among its projects", async () => {
  await ingest(repositoryOf("quill-ui"))
  await ingest(repositoryOf("tide-tables"))
  await ingest(resumeOf("resume"))
  expect(await drawnOrder()).toEqual(ownWithRepositories)
})

test("a resume read for its entries after the repositories keeps its own order", async () => {
  await ingest({ ...resume, content: "resume", facts: ["Built ERP modules"] })
  await ingest(repositoryOf("quill-ui"))
  await ingest(repositoryOf("tide-tables"))
  await fileUnderEntries(resumeOf("resume"))
  expect(await drawnOrder()).toEqual(ownWithRepositories)
})

test("a new resume puts the repositories among its projects, not after the one it replaces", async () => {
  await ingest(resumeOf("first resume"))
  await ingest(repositoryOf("quill-ui"))
  await ingest(repositoryOf("tide-tables"))
  const second = await ingest(resumeOf("second resume"))
  await replaceBase(second.documentId!)
  expect(await drawnOrder()).toEqual(ownWithRepositories)
})

test("only a project read from GitHub is a repository", async () => {
  await ingest({
    ...repositoryOf("quill-ui"),
    entries: [{ ...header, kind: "role", title: "Maintainer", facts: ["Maintains quill-ui"] }],
  })
  expect((await readBase()).map((entry) => [entry.title, entry.repository])).toEqual([
    ["Maintainer", false],
  ])
})

test("entries are placed one store at a time, so a repository and a resume read together never deadlock", async () => {
  const holder = await pool.connect()
  await holder.query("begin")
  await holder.query("select pg_advisory_xact_lock($1)", [placementLock])
  let stored = false
  const storing = Promise.all([
    ingest(repositoryOf("quill-ui")).then(() => (stored = true)),
    replaceBase("00000000-0000-4000-8000-000000000000").then(() => (stored = true)),
  ])
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(stored).toBe(false)
  await holder.query("commit")
  holder.release()
  await storing
  expect(await drawnOrder()).toEqual(["project quill-ui"])
})
