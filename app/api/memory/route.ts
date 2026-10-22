import { store } from "@/lib/store"

export async function GET() {
  return Response.json({ remembered: await store.rememberedCount() })
}

export async function DELETE() {
  await store.forgetJobs()
  return Response.json({ remembered: 0 })
}
