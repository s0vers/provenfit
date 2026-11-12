import { z } from "zod"

import { watchTask, type TaskEvent } from "@/lib/worker/tasks"

/**
 * Follows one task as server-sent events: where it stands now, then each thing it reports, until it ends. The
 * conversation opens this for the task working on it, including after the page was left and opened again.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id)
  if (!id.success) return new Response(null, { status: 404 })

  const encoder = new TextEncoder()
  let unwatch = () => {}
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true
      const close = () => {
        if (!open) return
        open = false
        unwatch()
        controller.close()
      }
      const send = (event: TaskEvent) => {
        if (!open) return
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
        if (event.type === "end") close()
      }
      request.signal.addEventListener("abort", close)
      unwatch = await watchTask(id.data, send)
      // The task may have ended, or the browser left, while the watch was being set up.
      if (!open) unwatch()
    },
    cancel: () => unwatch(),
  })
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      // Without this a proxy in front of the app may hold the events back until the task ends.
      "Cache-Control": "no-cache, no-transform",
    },
  })
}
