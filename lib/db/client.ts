import { Pool, type QueryResultRow } from "pg"

// Docker Compose sets DATABASE_URL. Outside Docker the default reaches the Compose database on its published port.
const url = process.env.DATABASE_URL ?? "postgres://provenfit:provenfit@localhost:7587/provenfit"

// Next reloads modules in development, and each reload would otherwise open a new pool.
const held = globalThis as { provenfitPool?: Pool }
export const pool = (held.provenfitPool ??= new Pool({ connectionString: url }))

export async function query<Row extends QueryResultRow>(text: string, values: unknown[] = []) {
  return (await pool.query<Row>(text, values)).rows
}
