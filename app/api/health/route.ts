import { reachable } from "@/lib/db/client"
import { embedderState } from "@/lib/knowledge/embed"

export async function GET() {
  const embedder = embedderState()
  return (await reachable())
    ? Response.json({ ok: true, embedder })
    : Response.json({ ok: false, embedder }, { status: 503 })
}
