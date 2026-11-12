import { z } from "zod"

import { chat, chatMessages, deleteConversation } from "@/lib/chat"
import type { ChatEvent } from "@/lib/chat-types"
import { errorMessage } from "@/lib/pipeline"

export const maxDuration = 300

/** One conversation's messages, as the UI renders them. */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id")
  if (!id)
    return Response.json({ error: "Pass a conversation id." }, { status: 400 })
  return Response.json(await chatMessages(id))
}

/**
 * Streams one reply as NDJSON lines of ChatEvent. Without a conversationId this starts a new conversation,
 * and the first line names it.
 */
export async function POST(request: Request) {
  const body = z
    .object({
      message: z.string().trim().min(1).max(8000),
      conversationId: z.string().max(64).nullish(),
    })
    .safeParse(await request.json().catch(() => null))
  if (!body.success) {
    const tooLong = body.error.issues.some(
      (issue) => issue.code === "too_big" && issue.path[0] === "message"
    )
    return Response.json(
      {
        error: tooLong
          ? "Keep the message under 8000 characters."
          : "Write a message first.",
      },
      { status: 400 }
    )
  }
  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: ChatEvent) =>
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
      try {
        for await (const event of chat(
          body.data.message,
          body.data.conversationId ?? null,
          request.signal
        ))
          send(event)
      } catch (error) {
        if (request.signal.aborted) return controller.close()
        send({ type: "error", message: errorMessage(error) })
      }
      controller.close()
    },
  })
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  })
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get("id")
  if (!id)
    return Response.json({ error: "Pass a conversation id." }, { status: 400 })
  await deleteConversation(id)
  return new Response(null, { status: 204 })
}
