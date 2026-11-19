import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { untrusted } from "@/lib/ai/untrusted"
import { query } from "@/lib/db/client"
import { skillResult, type SkillResult } from "@/lib/skills/results"

export type Message = {
  id: string
  role: "user" | "agent"
  text: string
  result: SkillResult | null
  tool: ToolUse | null
  reasoning: string | null
  file: AttachedFile | null
  createdAt: string
}

export type Held = { usd: number | null; about: string; state: "waiting" | "approved" | "declined" }
type ToolUse = { name: string; input: unknown; output?: unknown; failed?: boolean; held?: Held }
type AttachedFile = { name: string; type: string }

const toolUse = z.object({
  name: z.string(),
  input: z.unknown(),
  output: z.unknown().optional(),
  failed: z.boolean().optional(),
  held: z
    .object({
      usd: z.number().nullable(),
      about: z.string(),
      state: z.enum(["waiting", "approved", "declined"]),
    })
    .optional(),
})
const attachedFile = z.object({ name: z.string(), type: z.string() })

export async function newThread(kind: "general" | "report", title: string) {
  const [thread] = await query<{ id: string }>(
    "insert into threads (kind, title) values ($1, $2) returning id",
    [kind, title],
  )
  return thread.id
}

export async function jobThread(jobId: string) {
  const [thread] = await query<{ id: string }>(
    `insert into threads (kind, subject_id, title)
     select 'job', id, case when company = '' then title else title || ' at ' || company end
     from jobs where id = $1
     on conflict (kind, subject_id) do update set kind = excluded.kind
     returning id`,
    [jobId],
  )
  return thread?.id ?? null
}

export type Chat = {
  id: string
  kind: "general" | "report" | "job"
  title: string
  label: string
  jobId: string | null
}

const chats = `select threads.id, threads.kind, threads.title, threads.updated_at,
         case when threads.kind = 'job' then threads.subject_id end as "jobId",
         coalesce(nullif(threads.title, ''), left(regexp_replace(asked.text,
           ' \\(job [0-9a-f-]{36}(, search "[^"]*")?\\)', '', 'g'), 80), '') as label
  from threads
  left join lateral (
    select text from messages where thread_id = threads.id and role = 'user'
    order by created_at, ctid limit 1
  ) asked on true
  where threads.kind in ('general', 'report', 'job')`

export async function findThread(id: string): Promise<Chat | null> {
  const [chat] = await query<Chat>(`${chats} and threads.id = $1`, [id])
  return chat ?? null
}

export type ListedChat = Omit<Chat, "title" | "jobId"> & { updatedAt: Date }

export async function listThreads(): Promise<ListedChat[]> {
  const rows = await query<Chat & { updated_at: Date }>(
    `${chats} and exists (
       select 1 from messages
       where thread_id = threads.id and (threads.kind = 'report' or role = 'user')
     )
     order by threads.updated_at desc`,
  )
  return rows.map(({ id, kind, label, updated_at }) => ({ id, kind, label, updatedAt: updated_at }))
}

export async function renameThread(id: string, title: string) {
  const renamed = await query(
    "update threads set title = $2 where id = $1 and kind in ('general', 'report') returning id",
    [id, title],
  )
  return renamed.length > 0
}

export async function nameThread(id: string) {
  const asked = await query<{ text: string }>(
    `select text from (
       select text, created_at, ctid from messages where thread_id = $1 and role = 'user'
       order by created_at desc, ctid desc limit 3
     ) last order by created_at, ctid`,
    [id],
  )
  if (!asked.length) return
  const said = untrusted(
    "chat_messages",
    asked.map(({ text }) => text.slice(0, 300)).join("\n---\n"),
  )
  const { name } = await generate({
    name: "name-thread",
    tier: "fast",
    effort: "low",
    maxOutputTokens: 40,
    timeoutMs: 10_000,
    unattended: false,
    schema: z.object({ name: z.string().nullable() }),
    system: `Name a chat between a job seeker and their assistant, from what the user said in it, in three to six
words, as a list of chats would show it: "Frontend roles in Berlin", "Resume for Quillstack". No quotes and no
full stop. When the words say nothing about what the chat is for yet, as with a greeting, the name is null.
${said.rule}`,
    prompt: said.block,
  })
  const title = name
    ?.trim()
    .replace(/^["'“]+|["'”.]+$/g, "")
    .slice(0, 80)
  if (title) await query("update threads set title = $2 where id = $1 and title = ''", [id, title])
}

export async function deleteThread(id: string) {
  await query("delete from threads where id = $1 and kind in ('general', 'report', 'job')", [id])
}

export async function addMessage(
  threadId: string,
  role: Message["role"],
  text: string,
  result?: SkillResult,
  parts: { tool?: ToolUse; reasoning?: string; file?: AttachedFile } = {},
) {
  const json = (value: unknown) => (value === undefined ? null : JSON.stringify(value))
  const [message] = await query<{ id: string }>(
    `insert into messages (thread_id, role, text, result, tool, reasoning, file)
     values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [
      threadId,
      role,
      text,
      json(result),
      json(parts.tool),
      parts.reasoning ?? null,
      json(parts.file),
    ],
  )
  await query("update threads set updated_at = now() where id = $1", [threadId])
  return message.id
}

const keptChars = 2000
export const shortened = (value: unknown): unknown => {
  const text = typeof value === "string" ? value : JSON.stringify(value)
  if (text === undefined || text.length <= keptChars) return value
  return `${text.slice(0, keptChars)}… (${text.length - keptChars} more characters)`
}

export const addCard = (threadId: string, name: string, input: unknown, result: SkillResult) =>
  addMessage(threadId, "agent", "", result, { tool: { name, input: shortened(input) } })

export async function messagesIn(threadId: string, limit?: number): Promise<Message[]> {
  const rows = await query<{
    id: string
    role: Message["role"]
    text: string
    result: unknown
    tool: unknown
    reasoning: string | null
    file: unknown
    created_at: Date
  }>(
    `select id, role, text, result, tool, reasoning, file, created_at from (
       select *, ctid from messages where thread_id = $1 order by created_at desc, ctid desc limit $2
     ) recent order by created_at, ctid`,
    [threadId, limit ?? null],
  )
  return rows.map(({ created_at, result, tool, file, ...message }) => ({
    ...message,
    tool: toolUse.safeParse(tool).data ?? null,
    file: attachedFile.safeParse(file).data ?? null,
    result: skillResult.safeParse(result).data ?? null,
    createdAt: created_at.toISOString(),
  }))
}

export async function rewindTo(threadId: string, messageId: string) {
  const removed = await query(
    `delete from messages where thread_id = $1 and created_at >=
       (select created_at from messages where id = $2 and thread_id = $1)
     returning id`,
    [threadId, messageId],
  )
  return removed.length > 0
}

const thisTurn = `created_at > (select created_at from messages where thread_id = $1 and role = 'user'
                   order by created_at desc, ctid desc limit 1)`

export async function moveHeld(threadId: string, from: Held["state"], to: Held["state"]) {
  const moved = await query(
    `update messages set tool = jsonb_set(tool, '{held,state}', to_jsonb($3::text))
     where thread_id = $1 and result is null and tool->'held'->>'state' = $2 and ${thisTurn}
     returning id`,
    [threadId, from, to],
  )
  return moved.length
}

export async function approveHeld(messageId: string) {
  await query(
    `update messages set tool = jsonb_set(tool, '{held,state}', '"approved"') where id = $1`,
    [messageId],
  )
}

export async function approvedHeld(threadId: string) {
  return query<{ id: string; name: string; input: unknown; about: string }>(
    `select id, tool->>'name' as name, tool->'input' as input, tool->'held'->>'about' as about
     from messages
     where thread_id = $1 and result is null and tool->'held'->>'state' = 'approved' and ${thisTurn}
     order by created_at, ctid`,
    [threadId],
  )
}

export async function setTool(messageId: string, tool: ToolUse) {
  await query("update messages set tool = $2 where id = $1", [messageId, JSON.stringify(tool)])
}

export async function fillHeld(messageId: string, result: SkillResult) {
  await query("update messages set result = $2, tool = tool - 'held' where id = $1", [
    messageId,
    JSON.stringify(result),
  ])
}

export async function dropLastReply(threadId: string, { keep = false } = {}) {
  if (keep) {
    await query(
      `delete from messages
       where thread_id = $1 and role = 'agent' and tool is null and result is null and ${thisTurn}`,
      [threadId],
    )
    return
  }
  await query(
    `with asked as (
       select created_at, file is not null as attached from messages
       where thread_id = $1 and role = 'user' order by created_at desc, ctid desc limit 1
     ), read as (
       select messages.id from messages, asked
       where thread_id = $1 and role = 'agent' and messages.created_at > asked.created_at
         and asked.attached and result->>'kind' = 'import_document'
       order by messages.created_at, messages.ctid limit 1
     )
     delete from messages using asked
     where thread_id = $1 and role = 'agent' and messages.created_at > asked.created_at
       and messages.id not in (select id from read)
       and result->>'kind' is distinct from 'daily_search'`,
    [threadId],
  )
}

export async function documentUnread(threadId: string) {
  const [last] = await query<{ unread: boolean }>(
    `select file is not null and not exists (
       select 1 from messages card
       where card.thread_id = $1 and card.created_at > asked.created_at
         and card.result->>'kind' = 'import_document'
     ) as unread
     from messages asked where thread_id = $1 and role = 'user'
     order by created_at desc, ctid desc limit 1`,
    [threadId],
  )
  return last?.unread ?? false
}
