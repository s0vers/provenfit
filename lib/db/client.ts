import { Pool, type QueryResultRow } from "pg"

const url = process.env.DATABASE_URL ?? "postgres://provenfit:provenfit@localhost:7587/provenfit"

const held = globalThis as { provenfitPool?: Pool }
export const pool = (held.provenfitPool ??= new Pool({ connectionString: url }))

const storable = (value: unknown) =>
  typeof value === "string" ? value.replace(/\u0000|\\u0000/g, "") : value

export async function query<Row extends QueryResultRow>(text: string, values: unknown[] = []) {
  return (await pool.query<Row>(text, values.map(storable))).rows
}

export async function reachable() {
  try {
    await pool.query("select 1")
    return true
  } catch {
    return false
  }
}
