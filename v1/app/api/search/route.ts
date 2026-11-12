import { SearchCriteriaSchema } from "@/lib/domain"
import { startSearch } from "@/lib/pipeline"

/** Starts a search task and answers with its id; the page follows it at /api/tasks/:id/events. */
export async function POST(request: Request) {
  const criteria = SearchCriteriaSchema.safeParse(
    await request.json().catch(() => null)
  )
  if (!criteria.success)
    return Response.json({ error: "Check the search fields." }, { status: 400 })
  const started = await startSearch(criteria.data)
  return "conflict" in started
    ? Response.json({ taskId: started.conflict }, { status: 409 })
    : Response.json({ taskId: started.taskId }, { status: 202 })
}
