import { connection } from "next/server"

import { query } from "@/lib/db"

/** Liveness for Docker: the server answers and Postgres is reachable. */
export async function GET() {
  await connection()
  try {
    await query("select 1")
    return Response.json({ ok: true })
  } catch (error) {
    return Response.json(
      { ok: false, error: (error as Error).message },
      { status: 503 }
    )
  }
}
