import { query } from "@/lib/db/client"
import { skillResult, type SkillResult } from "@/lib/skills/results"

export type Message = {
  id: string
  role: "user" | "agent"
  text: string
  /** What a skill returned for this message, shown as its card. */
  result: SkillResult | null
  createdAt: string
}

/** The one conversation that is about nothing in particular. It is made the first time it is asked for. */
export async function generalThread(): Promise<string> {
  // Two requests can arrive together on a first visit; the database keeps one thread and both get it.
  const [thread] = await query<{ id: string }>(
    `insert into threads (kind, title) values ('general', 'Chat')
     on conflict (kind) where kind = 'general' do update set kind = excluded.kind
     returning id`,
  )
  return thread.id
}

export async function addMessage(
  threadId: string,
  role: Message["role"],
  text: string,
  result?: SkillResult,
) {
  const [message] = await query<{ id: string }>(
    "insert into messages (thread_id, role, text, result) values ($1, $2, $3, $4) returning id",
    [threadId, role, text, result ? JSON.stringify(result) : null],
  )
  await query("update threads set updated_at = now() where id = $1", [threadId])
  return message.id
}

/** A thread's messages, oldest first. With a limit, the most recent ones. */
export async function messagesIn(threadId: string, limit?: number): Promise<Message[]> {
  const rows = await query<{
    id: string
    role: Message["role"]
    text: string
    result: unknown
    created_at: Date
  }>(
    `select id, role, text, result, created_at from (
       select *, ctid from messages where thread_id = $1 order by created_at desc, ctid desc limit $2
     ) recent order by created_at, ctid`,
    [threadId, limit ?? null],
  )
  return rows.map(({ created_at, result, ...message }) => ({
    ...message,
    // A result written by an older version may no longer fit; the message still shows without its card.
    result: skillResult.safeParse(result).data ?? null,
    createdAt: created_at.toISOString(),
  }))
}
