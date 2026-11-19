import { notFound } from "next/navigation"
import { connection } from "next/server"
import { z } from "zod"

import { ChatScreen } from "@/components/conversation/chat-screen"
import { findThread } from "@/lib/threads"

export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  await connection()
  const id = z.uuid().safeParse((await params).id)
  const chat = id.success ? await findThread(id.data) : null
  if (!chat) notFound()
  return <ChatScreen chat={chat} />
}
