import { SearchCriteriaSchema } from "@/lib/domain"
import { errorMessage, runSearch } from "@/lib/pipeline"

export const maxDuration = 300

/** Streams pipeline events as newline-delimited JSON. */
export async function POST(request: Request) {
  const criteria = SearchCriteriaSchema.safeParse(
    await request.json().catch(() => null)
  )
  if (!criteria.success)
    return Response.json({ error: "Check the search fields." }, { status: 400 })

  const events = runSearch(criteria.data)
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const send = (event: unknown) =>
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
      try {
        const { value, done } = await events.next()
        if (done) controller.close()
        else send(value)
      } catch (error) {
        send({ type: "error", message: errorMessage(error) })
        controller.close()
      }
    },
    async cancel() {
      await events.return(undefined)
    },
  })
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  })
}
