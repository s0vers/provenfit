import { store } from "@/lib/store"

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? undefined
  return Response.json(
    await store.events(id ? { limit: 50, chunkId: id } : { limit: 150 })
  )
}
