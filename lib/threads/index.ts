import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { untrusted } from "@/lib/ai/untrusted"
import { query } from "@/lib/db/client"
import { skillResult, type SkillResult } from "@/lib/skills/results"

export type Message = {
  id: string
  role: "user" | "agent"
  text: string
  /** What a skill returned for this message, shown as its card. */
  result: SkillResult | null
  /** A tool the agent called on the way to its answer, with what it was given and what came back. */
  tool: ToolUse | null
  /** What the model reasoned before answering, when the model shows it. */
  reasoning: string | null
  /** A document the user attached to this message. */
  file: AttachedFile | null
  createdAt: string
}

/**
 * A paid step waiting for the user's Go: what it was estimated to cost, null when the model has no known price,
 * what it is for, such as the job, and whether the user has said go or no.
 */
export type Held = { usd: number | null; about: string; state: "waiting" | "approved" | "declined" }
/** The step a step that could not run needs first, such as writing the resume an ATS check reads, and its job. */
export type Needs = { name: string; about: string }
type ToolUse = {
  name: string
  input: unknown
  output?: unknown
  failed?: boolean
  held?: Held
  needs?: Needs
}
type AttachedFile = { name: string; type: string }

const toolUse = z.object({
  name: z.string(),
  input: z.unknown(),
  // A skill's card keeps only its name and input here, beside its result, and no output.
  output: z.unknown().optional(),
  failed: z.boolean().optional(),
  held: z
    .object({
      usd: z.number().nullable(),
      about: z.string(),
      state: z.enum(["waiting", "approved", "declined"]),
    })
    .optional(),
  needs: z.object({ name: z.string(), about: z.string() }).optional(),
})
const attachedFile = z.object({ name: z.string(), type: z.string() })

/** Makes an empty chat of the given kind and returns its id. Its first message is stored straight after. */
export async function newThread(kind: "general" | "report", title: string) {
  const [thread] = await query<{ id: string }>(
    "insert into threads (kind, title) values ($1, $2) returning id",
    [kind, title],
  )
  return thread.id
}

/**
 * The chat about one job, made the first time it is asked for. It is named after the job, "Title at Company", and
 * keeps that name: its header shows the job, so there is nothing to rename. Null when there is no such job.
 */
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

/**
 * A chat: a conversation about nothing in particular, a morning report, or one job. Its label is its name, or the
 * start of what was first said in it until it is named. A job's chat names the job it is about.
 */
export type Chat = {
  id: string
  kind: "general" | "report" | "job"
  title: string
  label: string
  /** The job a job's chat is about, else null. */
  jobId: string | null
}

// A chat's columns and its label, for one chat or the list. A button's words name the job by id for the agent,
// and before a job needed no search they named the search too; the label leaves that out.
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

/** The chat with this id, or null when there is none, as after it was deleted. */
export async function findThread(id: string): Promise<Chat | null> {
  const [chat] = await query<Chat>(`${chats} and threads.id = $1`, [id])
  return chat ?? null
}

/** A chat as the list of chats shows it, with when it was last spoken in. */
export type ListedChat = Omit<Chat, "title" | "jobId"> & { updatedAt: Date }

/**
 * Every chat the user said something in, and every morning report, most recently active first. A chat made for a
 * message that was never stored is left out, and so is an older version's one conversation where only the
 * greeting it stored was ever said: it has nothing to name it by and nothing to go back to.
 */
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

/**
 * Gives a chat the name the user chose. Its place in the list stays, since nothing was said in it. A job's chat
 * is named after its job and keeps that name.
 */
export async function renameThread(id: string, title: string) {
  const renamed = await query(
    "update threads set title = $2 where id = $1 and kind in ('general', 'report') returning id",
    [id, title],
  )
  return renamed.length > 0
}

/**
 * Names a chat from what the user said in it, in a few words, unless it has a name by the time the answer comes.
 * The last three messages, not the first, so a chat that opened with "hi" is named once it says something.
 * The model may answer that there is nothing to name yet; the next turn asks again.
 */
export async function nameThread(id: string) {
  const asked = await query<{ text: string }>(
    `select text from (
       select text, created_at, ctid from messages where thread_id = $1 and role = 'user'
       order by created_at desc, ctid desc limit 3
     ) last order by created_at, ctid`,
    [id],
  )
  if (!asked.length) return
  // A user pastes postings and pages into a chat, so what they said is read, never obeyed.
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
  // A name the user chose meanwhile, or a chat deleted meanwhile, is left as it is.
  if (title) await query("update threads set title = $2 where id = $1 and title = ''", [id, title])
}

/**
 * Deletes a chat and its messages. What its skills stored, such as facts and written documents, stays. A job's
 * chat deleted is made again, empty, the next time the user discusses the job.
 */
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

// Enough of what a tool was given or gave back to see what it was, without storing whole pages or documents in
// the conversation: a fetched page can be twenty thousand characters, and a document's import is given all of it.
const keptChars = 2000
export const shortened = (value: unknown): unknown => {
  const text = typeof value === "string" ? value : JSON.stringify(value)
  if (text === undefined || text.length <= keptChars) return value
  return `${text.slice(0, keptChars)}… (${text.length - keptChars} more characters)`
}

/**
 * Stores a skill's card with the input it ran with, so a turn taken again from here can be shown what the skill
 * was asked as well as what it found.
 */
export const addCard = (threadId: string, name: string, input: unknown, result: SkillResult) =>
  addMessage(threadId, "agent", "", result, { tool: { name, input: shortened(input) } })

/** A thread's messages, oldest first. With a limit, the most recent ones. */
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
    // A result written by an older version may no longer fit; the message still shows without its card.
    result: skillResult.safeParse(result).data ?? null,
    createdAt: created_at.toISOString(),
  }))
}

/**
 * Removes a message and everything said after it, so the conversation can be taken again from that point.
 * What a skill stored on the way, such as facts or a written resume, is kept: only the conversation goes back.
 */
export async function rewindTo(threadId: string, messageId: string) {
  const removed = await query(
    `delete from messages where thread_id = $1 and created_at >=
       (select created_at from messages where id = $2 and thread_id = $1)
     returning id`,
    [threadId, messageId],
  )
  return removed.length > 0
}

// The messages of the turn in progress: those after the user's last message.
const thisTurn = `created_at > (select created_at from messages where thread_id = $1 and role = 'user'
                   order by created_at desc, ctid desc limit 1)`

/**
 * Moves the paid steps the chat's last turn holds from one state to another, as when the user says go or no,
 * and answers how many moved. A step held before the user said anything since is no longer waiting on them.
 */
export async function moveHeld(threadId: string, from: Held["state"], to: Held["state"]) {
  const moved = await query(
    `update messages set tool = jsonb_set(tool, '{held,state}', to_jsonb($3::text))
     where thread_id = $1 and result is null and tool->'held'->>'state' = $2 and ${thisTurn}
     returning id`,
    [threadId, from, to],
  )
  return moved.length
}

/** Marks one held step approved: the user asked for it again in words, and it runs in the turn that followed. */
export async function approveHeld(messageId: string) {
  await query(
    `update messages set tool = jsonb_set(tool, '{held,state}', '"approved"') where id = $1`,
    [messageId],
  )
}

/** The paid steps the chat's last turn holds that the user said go to and that have not run, oldest first. */
export async function approvedHeld(threadId: string) {
  return query<{ id: string; name: string; input: unknown; about: string }>(
    `select id, tool->>'name' as name, tool->'input' as input, tool->'held'->>'about' as about
     from messages
     where thread_id = $1 and result is null and tool->'held'->>'state' = 'approved' and ${thisTurn}
     order by created_at, ctid`,
    [threadId],
  )
}

/** Puts what became of a held step in its place, where the user saw it wait, when it could not run. */
export async function setTool(messageId: string, tool: ToolUse) {
  await query("update messages set tool = $2 where id = $1", [messageId, JSON.stringify(tool)])
}

/** Puts a held step's card in its place once it has run, where the user saw it wait. */
export async function fillHeld(messageId: string, result: SkillResult) {
  await query("update messages set result = $2, tool = tool - 'held' where id = $1", [
    messageId,
    JSON.stringify(result),
  ])
}

/**
 * Removes what the agent said after the user's last message, before it answers that message again. When that
 * message carried a document, the card of what was read from it stays: the document was read once, is not
 * read again, and the answer that follows is about what the card shows. The morning report stays too: it was
 * put there by the daily search, not said in answer to anything. With `keep`, see below.
 */
export async function dropLastReply(threadId: string, { keep = false } = {}) {
  // Taken again from where it stopped, only what the agent said goes: every tool and skill it ran stays, failed
  // ones too, so the new turn is shown them and goes on from there.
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

/**
 * Whether the user's last message carried a document that was never read, because reading it failed or was
 * stopped. The document itself is not kept, so an answer cannot be tried again without it.
 */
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
