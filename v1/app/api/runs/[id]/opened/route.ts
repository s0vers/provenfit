import { store } from "@/lib/store"

/** Called by the browser once a scheduled run is on screen; page renders cannot do it, since links prefetch them. */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  await store.markOpened(id)
  return new Response(null, { status: 204 })
}
