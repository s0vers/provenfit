import { query } from "@/lib/db/client"

export type Message = {
  id: string
  role: "user" | "agent"
  text: string
  createdAt: string
}

/** The one conversation that is about nothing in particular. It is made the first time it is asked for. */
export async function generalThread(): Promise<string> {
  const [existing] = await query<{ id: string }>(
    "select id from threads where kind = 'general' order by created_at limit 1",
  )
  if (existing) return existing.id
  const [created] = await query<{ id: string }>(
    "insert into threads (kind, title) values ('general', 'Chat') returning id",
  )
  return created.id
}

export async function addMessage(threadId: string, role: Message["role"], text: string) {
  const [message] = await query<{ id: string }>(
    "insert into messages (thread_id, role, text) values ($1, $2, $3) returning id",
    [threadId, role, text],
  )
  await query("update threads set updated_at = now() where id = $1", [threadId])
  return message.id
}

/** A thread's messages, oldest first. With a limit, the most recent ones. */
export async function messagesIn(threadId: string, limit?: number): Promise<Message[]> {
  const rows = await query<{ id: string; role: Message["role"]; text: string; created_at: Date }>(
    `select id, role, text, created_at from (
       select * from messages where thread_id = $1 order by created_at desc, id desc limit $2
     ) recent order by created_at, id`,
    [threadId, limit ?? null],
  )
  return rows.map(({ created_at, ...message }) => ({
    ...message,
    createdAt: created_at.toISOString(),
  }))
}
