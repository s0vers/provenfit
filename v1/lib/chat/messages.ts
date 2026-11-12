import "server-only"

import type { ModelMessage, ToolResultPart } from "ai"

import type { ChatConversation } from "@/lib/chat-types"
import { query } from "@/lib/db"
import { newId } from "@/lib/store"

/** A row of chat_messages: one message, stored as the provider saw it. */
type Row = { id: string; role: string; content: unknown }

/** An Anthropic content block, the shape rows written before Provenfit used the AI SDK hold. */
type LegacyBlock = {
  type: string
  id?: string
  name?: string
  input?: unknown
  tool_use_id?: string
  content?: unknown
  is_error?: boolean
  toolCallId?: string
  toolName?: string
}

const legacyText = (content: unknown) =>
  typeof content === "string" ? content : JSON.stringify(content)

/**
 * Rows as messages. Rows from before the AI SDK hold Anthropic's blocks and are read into the same shape here,
 * so an old conversation keeps going: tool_use becomes a tool call, a user turn of tool_result blocks becomes a
 * tool message, and old thinking blocks are dropped, since a finished turn's reasoning is never sent back.
 */
function toMessages(rows: Row[]): { id: string; message: ModelMessage }[] {
  const toolNames = new Map<string, string>()
  return rows.map(({ id, role, content }) => {
    if (typeof content === "string")
      return { id, message: { role, content } as ModelMessage }
    const blocks = content as LegacyBlock[]
    if (role === "user" && blocks.some((b) => b.type === "tool_result")) {
      const results: ToolResultPart[] = blocks.map((b) => ({
        type: "tool-result",
        toolCallId: b.tool_use_id ?? "",
        toolName: toolNames.get(b.tool_use_id ?? "") ?? "unknown",
        output: b.is_error
          ? { type: "error-text", value: legacyText(b.content) }
          : { type: "text", value: legacyText(b.content) },
      }))
      return { id, message: { role: "tool", content: results } }
    }
    const parts = blocks.flatMap((b) => {
      if (b.type === "tool_use") {
        toolNames.set(b.id ?? "", b.name ?? "")
        return [
          {
            type: "tool-call",
            toolCallId: b.id,
            toolName: b.name,
            input: b.input,
          },
        ]
      }
      if (b.type === "thinking" || b.type === "redacted_thinking") return []
      if (b.type === "tool-call")
        toolNames.set(b.toolCallId ?? "", b.toolName ?? "")
      return [b]
    })
    return { id, message: { role, content: parts } as ModelMessage }
  })
}

const toolCallIds = (message: ModelMessage) =>
  message.role === "assistant" && Array.isArray(message.content)
    ? message.content.flatMap((p) =>
        p.type === "tool-call" && !p.providerExecuted ? [p.toolCallId] : []
      )
    : []

export const toolResultIds = (message: ModelMessage) =>
  message.role === "tool"
    ? message.content.flatMap((p) =>
        p.type === "tool-result" ? [p.toolCallId] : []
      )
    : []

/**
 * Every tool call with its result, and nothing else. A call whose result was never stored (a reply that broke
 * off mid-tool before turns were stored whole) would make the provider refuse every later turn.
 */
function paired(messages: { id: string; message: ModelMessage }[]) {
  const calls = new Set(messages.flatMap((m) => toolCallIds(m.message)))
  const results = new Set(messages.flatMap((m) => toolResultIds(m.message)))
  return messages.flatMap(
    ({ id, message }): { id: string; message: ModelMessage }[] => {
      if (message.role === "assistant" && Array.isArray(message.content)) {
        const content = message.content.filter(
          (p) =>
            p.type !== "tool-call" ||
            p.providerExecuted ||
            results.has(p.toolCallId)
        )
        return content.some((p) => p.type === "text" || p.type === "tool-call")
          ? [{ id, message: { ...message, content } }]
          : []
      }
      if (message.role === "tool") {
        const content = message.content.filter(
          (p) => p.type !== "tool-result" || calls.has(p.toolCallId)
        )
        return content.length ? [{ id, message: { ...message, content } }] : []
      }
      return [{ id, message }]
    }
  )
}

/** A conversation's stored messages, each with its row id, ready to send again. */
export async function stored(conversationId: string) {
  const rows = await query<Row>(
    "select id, role, content from chat_messages where conversation_id = $1 order by id",
    [conversationId]
  )
  return paired(toMessages(rows))
}

/**
 * The conversation to send. Nothing is trimmed: trimming earlier turns would invalidate later reasoning. Reasoning
 * is bound to the provider that wrote it, so another provider's reasoning parts are left out.
 */
export async function history(
  conversationId: string,
  provider: string
): Promise<ModelMessage[]> {
  return (await stored(conversationId)).map(({ message }) =>
    message.role === "assistant" && Array.isArray(message.content)
      ? {
          ...message,
          content: message.content.filter(
            (p) =>
              p.type !== "reasoning" ||
              p.providerOptions?.[provider] !== undefined
          ),
        }
      : message
  )
}

/** Stores messages in one statement, so a turn is either stored whole or not at all. */
export async function save(conversationId: string, messages: ModelMessage[]) {
  await query(
    `insert into chat_messages (conversation_id, role, content)
     select $1, m.value->>'role', m.value->'content' from jsonb_array_elements($2::jsonb) with ordinality as m(value, n) order by n`,
    [
      conversationId,
      JSON.stringify(
        messages.map((m) => ({ role: m.role, content: m.content }))
      ),
    ]
  )
  await query(
    "update chat_conversations set updated_at = now() where id = $1",
    [conversationId]
  )
}

/** A conversation is named after how it started, the way chat apps title a thread. */
const titleFrom = (text: string) => {
  const line = text.trim().split("\n")[0].replace(/\s+/g, " ")
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line
}

/** The conversation `id` names, or a new one titled after `text`; `title` is set only when it is new. */
export async function openConversation(
  id: string | null,
  text: string
): Promise<{ id: string; title?: string }> {
  if (
    id &&
    (await query("select 1 from chat_conversations where id = $1", [id])).length
  )
    return { id }
  const created = { id: newId(), title: titleFrom(text) }
  await query("insert into chat_conversations (id, title) values ($1, $2)", [
    created.id,
    created.title,
  ])
  return created
}

export async function conversations(): Promise<ChatConversation[]> {
  const rows = await query<{ id: string; title: string; updated_at: Date }>(
    "select id, title, updated_at from chat_conversations order by updated_at desc limit 50"
  )
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    updatedAt: r.updated_at.toISOString(),
  }))
}

export async function deleteConversation(id: string) {
  await query("delete from chat_messages where conversation_id = $1", [id])
  await query("delete from chat_conversations where id = $1", [id])
}
