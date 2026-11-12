import { query } from "@/lib/db"

/** Liveness for Docker: the server answers and Postgres is reachable. */
export async function GET() {
  try {
    await query("select 1")
    return Response.json({ ok: true })
  } catch (error) {
    console.error("health: Postgres unreachable:", (error as Error).message)
    return Response.json({ ok: false }, { status: 503 })
  }
}
