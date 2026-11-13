import { Pool, type QueryResultRow } from "pg"

// Docker Compose sets DATABASE_URL. Outside Docker the default reaches the Compose database on its published port.
const url = process.env.DATABASE_URL ?? "postgres://provenfit:provenfit@localhost:7587/provenfit"

// Next reloads modules in development, and each reload would otherwise open a new pool.
const held = globalThis as { provenfitPool?: Pool }
export const pool = (held.provenfitPool ??= new Pool({ connectionString: url }))

// Postgres cannot store a null character in text, or its escape in JSON, and refuses the whole statement.
// Text from a pasted message or a PDF can hold one, and it means nothing, so it is dropped on the way in.
const storable = (value: unknown) =>
  typeof value === "string" ? value.replace(/\u0000|\\u0000/g, "") : value

export async function query<Row extends QueryResultRow>(text: string, values: unknown[] = []) {
  return (await pool.query<Row>(text, values.map(storable))).rows
}
