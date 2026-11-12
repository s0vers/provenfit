import { afterAll, beforeAll } from "vitest"

import { pool, query } from "@/lib/db/client"
import { migrate } from "@/lib/db/migrate"

// Every test file starts from the full schema with no rows, so one file's leftovers cannot fail another.
beforeAll(async () => {
  await migrate()
  const tables = await query<{ name: string }>(
    "select tablename as name from pg_tables where schemaname = 'public' and tablename <> 'migrations'",
  )
  await query(`truncate ${tables.map((table) => table.name).join(", ")} cascade`)
})
afterAll(() => pool.end())
