import type { Pool } from "pg"

import { pool as appPool } from "./client"
import { migrations } from "./migrations"

export type Migration = { id: string; sql: string }

const migrationLock = 75860001

export async function migrate({ pool = appPool, until }: { pool?: Pool; until?: string } = {}) {
  const client = await pool.connect()
  try {
    await client.query("select pg_advisory_lock($1)", [migrationLock])
    await client.query(
      "create table if not exists migrations (id text primary key, applied_at timestamptz not null default now())",
    )
    const { rows } = await client.query<{ id: string }>("select id from migrations")
    const applied = new Set(rows.map((row) => row.id))
    for (const migration of migrations) {
      if (!applied.has(migration.id)) {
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
      if (migration.id === until) break
    }
  } finally {
    await client.query("select pg_advisory_unlock($1)", [migrationLock]).catch(() => {})
    client.release()
  }
}

const notReadyCodes = new Set(["57P03", "ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN"])

const notReady = (error: unknown): error is Error => {
  if (!(error instanceof Error)) return false
  const { code } = error as Error & { code?: string }
  if (code && notReadyCodes.has(code)) return true
  return error instanceof AggregateError && error.errors.some(notReady)
}

const startupWaits = [1, 2, 4, 8, 15, 15, 15, 15, 15, 15].map((seconds) => seconds * 1000)

export async function migrateWhenReady({
  pool = appPool,
  waits = startupWaits,
}: { pool?: Pool; waits?: number[] } = {}) {
  for (const wait of waits) {
    try {
      return await migrate({ pool })
    } catch (error) {
      if (!notReady(error)) throw error
      console.warn(
        `The database is not ready yet, trying again in ${wait / 1000} s:`,
        error.message,
      )
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
  return migrate({ pool })
}
