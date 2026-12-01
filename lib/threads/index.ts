import { z } from "zod"

import { hideKnownKeys } from "@/lib/ai/connect"
import { generate } from "@/lib/ai/generate"
import { untrusted } from "@/lib/ai/untrusted"
import { pool, query } from "@/lib/db/client"
import { ownerOf } from "@/lib/jobs/group"
import { savedSecrets } from "@/lib/settings"
import type { Review } from "@/lib/jobs/requirement"
import { skillResult, type SkillResult } from "@/lib/skills/results"
import { forgetTurnsFrom } from "@/lib/knowledge/use"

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

export type Held = {
  usd: number | null
  about: string
  state: "waiting" | "approved" | "declined" | "stopped"
}
type ToolUse = {
  name: string
  input: unknown
  output?: unknown
  outputLater?: boolean
  failed?: boolean
  held?: Held
}
type AttachedFile = { name: string; type: string }

const toolUse = z.object({
  name: z.string(),
  input: z.unknown(),
  output: z.unknown().optional(),
  outputLater: z.boolean().optional(),
  failed: z.boolean().optional(),
  held: z
    .object({
      usd: z.number().nullable(),
      about: z.string(),
      state: z.enum(["waiting", "approved", "declined", "stopped"]),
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
    [await ownerOf(jobId)],
  )
  return thread?.id ?? null
}

export async function adoptForJob(threadId: string, jobId: string) {
  const owner = await ownerOf(jobId)
  const client = await pool.connect()
  try {
    await client.query("begin")
    const { rows: before } = await client.query<{ id: string }>(
      `select id from threads where kind = 'job' and subject_id = $1 and id <> $2
       and not exists (select 1 from tasks where thread_id = threads.id and state = 'running')
       for update`,
      [owner, threadId],
    )
    for (const { id } of before) {
      await client.query("update messages set thread_id = $2 where thread_id = $1", [id, threadId])
      await client.query("update tasks set thread_id = $2 where thread_id = $1", [id, threadId])
      await client.query("delete from threads where id = $1", [id])
    }
    const { rowCount } = await client.query(
      `update threads t set kind = 'job', subject_id = j.id,
         title = case when j.company = '' then j.title else j.title || ' at ' || j.company end
       from jobs j
       where t.id = $1 and j.id = $2
         and not exists (select 1 from threads where kind = 'job' and subject_id = j.id)`,
      [threadId, owner],
    )
    await client.query("commit")
    return (rowCount ?? 0) > 0
  } catch (error) {
    await client.query("rollback")
    throw error
  } finally {
    client.release()
  }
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
      role === "user" ? hideKnownKeys(text, await savedSecrets()) : text,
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

type Row = {
  id: string
  role: Message["role"]
  text: string
  result: unknown
  tool: unknown
  reasoning: string | null
  file: unknown
  created_at: Date
  at?: string
}

const asMessage = (row: Row): Message => ({
  id: row.id,
  role: row.role,
  text: row.text,
  reasoning: row.reasoning,
  tool: toolUse.safeParse(row.tool).data ?? null,
  file: attachedFile.safeParse(row.file).data ?? null,
  result: skillResult.safeParse(row.result).data ?? null,
  createdAt: row.created_at.toISOString(),
})

export const cursor = z.object({ at: z.string().max(40), id: z.uuid() })
export type Cursor = z.infer<typeof cursor>
export type Page = { messages: Message[]; earlier: Cursor | null }

const pageTurns = 20

export async function messagesIn(threadId: string, limit?: number): Promise<Message[]>
export async function messagesIn(threadId: string, page: { before: Cursor | null }): Promise<Page>
export async function messagesIn(
  threadId: string,
  shape?: number | { before: Cursor | null },
): Promise<Message[] | Page> {
  if (typeof shape !== "object") {
    const rows = await query<Row>(
      `select id, role, text, result, tool, reasoning, file, created_at from (
         select *, ctid from messages where thread_id = $1 order by created_at desc, ctid desc limit $2
       ) recent order by created_at, ctid`,
      [threadId, shape ?? null],
    )
    return rows.map(asMessage)
  }
  const { before } = shape
  const rows = await query<Row & { at: string }>(
    `with start as (
       select created_at, id from messages
       where thread_id = $1 and role = 'user'
         and ($2::timestamptz is null or (created_at, id) < ($2::timestamptz, $3::uuid))
       order by created_at desc, id desc offset $4 limit 1
     )
     select id, role, text, result, reasoning, file, created_at, created_at::text as at,
            case when result is null and tool ? 'output'
                 then (tool - 'output') || '{"outputLater": true}' else tool end as tool
     from messages
     where thread_id = $1
       and ($2::timestamptz is null or (created_at, id) < ($2::timestamptz, $3::uuid))
       and (not exists (select 1 from start) or (created_at, id) >= (select created_at, id from start))
     order by created_at, id`,
    [threadId, before?.at ?? null, before?.id ?? null, pageTurns - 1],
  )
  const [first] = rows
  const [older] = first
    ? await query(
        "select 1 from messages where thread_id = $1 and (created_at, id) < ($2::timestamptz, $3::uuid) limit 1",
        [threadId, first.at, first.id],
      )
    : []
  return {
    messages: rows.map(asMessage),
    earlier: first && older ? { at: first.at, id: first.id } : null,
  }
}

export async function toolOutput(threadId: string, messageId: string): Promise<unknown> {
  const [row] = await query<{ output: unknown }>(
    "select tool->'output' as output from messages where id = $1 and thread_id = $2",
    [messageId, threadId],
  )
  return row?.output ?? undefined
}

export async function rewindTo(threadId: string, messageId: string) {
  await forgetTurnsFrom(threadId, messageId)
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
     where thread_id = $1 and result is null and tool->'held'->>'state' in ('approved', 'stopped')
       and ${thisTurn}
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

export async function shortenKeyInThreads(key: string, short: string) {
  await query(
    `update messages set text = replace(text, $1, $2), reasoning = replace(reasoning, $1, $2),
       tool = replace(tool::text, $1, $2)::jsonb, result = replace(result::text, $1, $2)::jsonb
     where strpos(text, $1) > 0 or strpos(reasoning, $1) > 0
        or strpos(tool::text, $1) > 0 or strpos(result::text, $1) > 0`,
    [key, short],
  )
  await query("update threads set title = replace(title, $1, $2) where strpos(title, $1) > 0", [
    key,
    short,
  ])
}

export async function markOffer(threadId: string, offerId: string, state: "tried" | "declined") {
  await query(
    `update messages set result = jsonb_set(result, '{state}', to_jsonb($3::text))
     where thread_id = $1 and result->>'kind' = 'connect_model' and result->>'offer' = $2`,
    [threadId, offerId, state],
  )
}

export async function correctReviewCards(
  jobId: string,
  correct: (review: Review) => Review | null,
) {
  const cards = await query<{ id: string; result: Extract<SkillResult, { kind: "review_job" }> }>(
    `select m.id, m.result from messages m
     where m.result->>'kind' = 'review_job'
       and m.result->>'jobId' in (
         select j.id::text from jobs j, jobs asked
         where asked.id = $1 and (j.id = asked.id or j.group_key = asked.group_key)
       )`,
    [jobId],
  )
  for (const card of cards) {
    const corrected = correct(card.result)
    if (corrected)
      await query("update messages set result = $2 where id = $1", [
        card.id,
        JSON.stringify({ ...card.result, ...corrected }),
      ])
  }
}
