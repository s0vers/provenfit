import { reachable } from "@/lib/db/client"

export async function GET() {
  return (await reachable())
    ? Response.json({ ok: true })
    : Response.json({ ok: false }, { status: 503 })
}
