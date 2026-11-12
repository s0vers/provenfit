import { store } from "@/lib/store"

export async function DELETE() {
  await store.forgetJobs()
  return Response.json({ remembered: 0 })
}
