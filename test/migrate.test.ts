import { expect, test } from "vitest"

import { query } from "@/lib/db/client"
import { migrate } from "@/lib/db/migrate"

test("the schema has every table in ARCHITECTURE.md", async () => {
  const rows = await query<{ table_name: string }>(
    "select table_name from information_schema.tables where table_schema = 'public' order by 1",
  )
  expect(rows.map((row) => row.table_name)).toEqual([
    "applications",
    "board_postings",
    "boards",
    "chunks",
    "documents",
    "feedback",
    "jobs",
    "learnings",
    "matches",
    "messages",
    "migrations",
    "model_calls",
    "questions",
    "searches",
    "settings",
    "tasks",
    "threads",
  ])
})

test("migrating twice applies each migration once", async () => {
  await migrate()
  const [{ count }] = await query<{ count: string }>("select count(*) from migrations")
  expect(count).toBe("11")
})

test("a document must belong to a known collection", async () => {
  await expect(
    query(
      "insert into documents (collection, origin, name, content_hash) values ('unknown', 'upload', 'x', 'h')",
    ),
  ).rejects.toThrow(/documents_collection_check/)
})
