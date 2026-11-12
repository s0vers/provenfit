import { z } from "zod"

import { SearchCriteriaSchema } from "@/lib/domain"
import { store } from "@/lib/store"

const Body = z.object({ enabled: z.boolean(), criteria: SearchCriteriaSchema })

/** Turns the daily search on with these criteria, or off. The scheduler reads it on its next hourly check. */
export async function PUT(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!body.success)
    return Response.json({ error: "Check the search fields." }, { status: 400 })
  await store.saveDailySearch(body.data.enabled, body.data.criteria)
  return Response.json({ enabled: body.data.enabled })
}
