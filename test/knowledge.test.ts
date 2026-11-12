import { beforeEach, expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import { dimensions } from "@/lib/knowledge/embed"
import { ingest } from "@/lib/knowledge/ingest"
import { retrieve } from "@/lib/knowledge/retrieve"

// A stand-in for the embedding model: each word lights one position, so texts that share words point the same way.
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

beforeEach(() => query("truncate documents cascade"))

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
