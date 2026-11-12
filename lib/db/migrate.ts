import { pool } from "./client"
import { migrations } from "./migrations"

export type Migration = { id: string; sql: string }

// Any fixed number works; it only has to be the same in every process.
const lock = 75860001

export async function migrate() {
  const client = await pool.connect()
  try {
    // The app and the worker start together and must not both apply the same migration.
    await client.query("select pg_advisory_lock($1)", [lock])
    await client.query(
      "create table if not exists migrations (id text primary key, applied_at timestamptz not null default now())",
    )
    const { rows } = await client.query<{ id: string }>("select id from migrations")
    const applied = new Set(rows.map((row) => row.id))
    for (const migration of migrations) {
      if (applied.has(migration.id)) continue
      await client.query("begin")
      try {
        await client.query(migration.sql)
        await client.query("insert into migrations (id) values ($1)", [migration.id])
        await client.query("commit")
      } catch (error) {
        await client.query("rollback")
        throw error
      }
    }
  } finally {
    await client.query("select pg_advisory_unlock($1)", [lock]).catch(() => {})
    client.release()
  }
}
