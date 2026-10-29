import "server-only"

import {
  streamText,
  tool,
  type ModelMessage,
  type ToolModelMessage,
  type ToolResultPart,
  type StepResult,
  type ToolSet,
} from "ai"
import { z } from "zod"

import { modelFor } from "@/lib/ai"
import type {
  ChatConversation,
  ChatEvent,
  ChatMessage,
  ChatPart,
} from "@/lib/chat-types"
import { query } from "@/lib/db"
import {
  chunkKinds,
  PreferencesSchema,
  type Chunk,
  type FactEvent,
} from "@/lib/domain"
import { embed } from "@/lib/embeddings"
import {
  addFacts,
  applyChanges,
  currentKnowledgeBase,
  factHeader,
  savePreferences,
  syncProfile,
} from "@/lib/knowledge"
import {
  MODEL_TRIES,
  modelTry,
  retryOrThrow,
  traceAttempt,
  usageOf,
} from "@/lib/llm"
import { factId } from "@/lib/rag/chunk"
import { newId, store } from "@/lib/store"

const MAX_TOOL_ROUNDS = 8

const SensitiveRule =
  "Never store date of birth, religion, marital status, family members' names, street address, blood group, government ids, or references' contact details, even when offered."

const tools = {
  search_facts: {
    description:
      "Hybrid search over the knowledge base. Use before answering a question or before adding a fact, to find what is already known.",
    schema: z.object({
      query: z.string().min(2),
      limit: z.number().int().min(1).max(12).optional(),
    }),
  },
  list_facts: {
    description:
      "List facts with ids, titles, and statuses, optionally of one kind or one status. For what needs review, list each of conflict, inferred, and stale.",
    schema: z.object({
      kind: z.enum(chunkKinds).optional(),
      status: z.enum(["confirmed", "inferred", "stale", "conflict"]).optional(),
    }),
  },
  fact_history: {
    description: "Every recorded change to one fact, newest first.",
    schema: z.object({ id: z.string() }),
  },
  add_fact: {
    description:
      "Add one new fact. One topic per fact, written to stand on its own (name the employer, role, project, or date). Search first; if a fact on the topic exists, update it instead.",
    schema: z.object({
      kind: z.enum(chunkKinds),
      title: z.string().min(2).max(120),
      text: z.string().min(2).max(4000),
      status: z.enum(["confirmed", "inferred"]),
      note: z.string().max(400).optional(),
    }),
  },
  update_fact: {
    description:
      "Change an existing fact. Pass only the fields that change. Setting status to confirmed resolves a conflict; clear the note then. For a work-experience fact, text lines starting with '- ' are that role's resume bullets.",
    schema: z.object({
      id: z.string(),
      title: z.string().min(2).max(120).optional(),
      header: z.string().min(2).max(400).optional(),
      text: z.string().min(2).max(4000).optional(),
      status: z.enum(["confirmed", "inferred", "stale", "conflict"]).optional(),
      note: z.string().max(400).optional(),
      reason: z.string().min(2).max(300),
    }),
  },
  retire_fact: {
    description:
      "Retire a fact that is wrong or no longer true. It leaves search but stays in history.",
    schema: z.object({ id: z.string(), reason: z.string().min(2).max(300) }),
  },
  update_preferences: {
    description:
      "Change job preferences. Pass only the fields that change; lists replace the old list.",
    schema: PreferencesSchema.partial(),
  },
} as const

type ToolName = keyof typeof tools

/** No tool executes inside the SDK: runTool runs each call, so a turn is stored only once its results exist. */
const toolSet: ToolSet = Object.fromEntries(
  Object.entries(tools).map(([name, t]) => [
    name,
    tool({ description: t.description, inputSchema: t.schema as z.ZodType }),
  ])
)

const view = (c: Chunk) => ({
  id: c.id,
  kind: c.kind,
  title: c.title,
  status: c.status,
  ...(c.note && { note: c.note }),
  source: c.source,
  updated: c.updatedAt.slice(0, 10),
  header: c.header,
  text: c.text,
})

/** Runs one tool call. Returns the text the model reads and whether any fact changed. */
async function runTool(
  name: ToolName,
  raw: unknown
): Promise<{ output: unknown; changed: boolean }> {
  const kb = await currentKnowledgeBase()
  if (!kb)
    throw new Error("There is no knowledge base yet. Upload a resume first.")
  switch (name) {
    case "search_facts": {
      const input = tools.search_facts.schema.parse(raw)
      const [vector] = await embed([input.query], "RETRIEVAL_QUERY")
      const hits = await store.search(vector, input.query, input.limit ?? 6)
      const byId = new Map(kb.chunks.map((c) => [c.id, c]))
      return {
        output: hits
          .map((h) => byId.get(h.chunkId))
          .filter((c) => c !== undefined)
          .map(view),
        changed: false,
      }
    }
    case "list_facts": {
      const input = tools.list_facts.schema.parse(raw)
      const facts = kb.chunks.filter(
        (c) =>
          (!input.kind || c.kind === input.kind) &&
          (!input.status || c.status === input.status)
      )
      return {
        output: facts.map((c) => ({
          id: c.id,
          kind: c.kind,
          title: c.title,
          status: c.status,
          ...(c.note && { note: c.note }),
        })),
        changed: false,
      }
    }
    case "fact_history": {
      const input = tools.fact_history.schema.parse(raw)
      return {
        output: await store.events({ limit: 20, chunkId: input.id }),
        changed: false,
      }
    }
    case "add_fact": {
      const input = tools.add_fact.schema.parse(raw)
      const summary = await addFacts(
        [
          {
            id: factId(input.kind, input.title),
            kind: input.kind,
            title: input.title,
            header: factHeader(input.kind, input.title, kb.profile.name),
            context: "",
            text: input.text,
            status: input.status,
            source: "chat",
            note: input.note ?? "",
            updatedAt: "",
          },
        ],
        "chat",
        "Added in chat"
      )
      const changed = summary.added.length + summary.updated.length > 0
      for (const fact of (await store.facts(summary.added)).values())
        await syncProfile(fact, { add: true })
      return {
        output: changed
          ? summary
          : {
              ...summary,
              message:
                "A near-identical fact already exists; nothing was added.",
            },
        changed,
      }
    }
    case "update_fact": {
      const input = tools.update_fact.schema.parse(raw)
      const old = (await store.facts([input.id])).get(input.id)
      if (!old || old.status === "retired")
        throw new Error(`No active fact with id ${input.id}.`)
      const title = input.title ?? old.title
      const next: Chunk = {
        ...old,
        title,
        header:
          input.header ??
          (input.title && old.source === "chat"
            ? factHeader(old.kind, title, kb.profile.name)
            : old.header),
        text: input.text ?? old.text,
        status: input.status ?? old.status,
        note: input.note ?? (input.status === "confirmed" ? "" : old.note),
        source: "chat",
      }
      const summary = await applyChanges(
        [{ op: "upsert", fact: next }],
        "chat",
        input.reason
      )
      await syncProfile(next)
      return { output: summary, changed: summary.updated.length > 0 }
    }
    case "retire_fact": {
      const input = tools.retire_fact.schema.parse(raw)
      const old = (await store.facts([input.id])).get(input.id)
      const summary = await applyChanges(
        [{ op: "retire", id: input.id }],
        "chat",
        input.reason
      )
      if (!old || !summary.retired.length)
        throw new Error(`No active fact with id ${input.id}.`)
      await syncProfile({ ...old, status: "retired" })
      return { output: summary, changed: true }
    }
    case "update_preferences": {
      const input = tools.update_preferences.schema.parse(raw)
      const preferences = { ...kb.preferences, ...input }
      const summary = await savePreferences(preferences)
      return { output: { preferences, ...summary }, changed: true }
    }
  }
}

/**
 * Frozen for the whole conversation. Anthropic's reasoning blocks are bound to everything before them, system
 * prompt included, and every provider caches the unchanged prefix, so nothing that changes between turns (such
 * as the list of facts) belongs here.
 */
function systemPrompt(name: string) {
  return `You keep the career knowledge base of ${name || "the user"}, who you are talking to. Provenfit uses it to judge job fit and write applications, so it must stay true, current, and free of duplicates.
The knowledge base is a set of atomic facts, each with an id, a kind, a status, and a source. Statuses: confirmed (stated as true), inferred (a guess), stale (outdated), conflict (two sources disagree; the note says how), retired (no longer true, kept only in history).

Answer questions from the facts; search before answering anything specific, and use list_facts for an overview. When the user tells you something new or corrects something, change the knowledge base right away with the tools, then say in one or two short sentences what changed, naming facts by title, not id.
- Facts also change outside this conversation: buttons on the page, uploads, and the job search. Never answer from what this conversation said earlier about a fact's text or status; read it again with search_facts or list_facts first.
- Search before adding. If a fact on the topic exists, update it rather than adding a second one.
- One topic per fact. Write facts so they stand alone: name the employer, role, project, or date they are about. Keep numbers and technologies exact.
- Record what the user states as confirmed. Record your own deductions only if the user agrees, as inferred.
- To resolve a conflict, correct the fact and set it to confirmed, and retire the wrong version if there is one.
- When something stops being true (a job ended, a preference changed), update the fact that says so; retire facts that were simply wrong.
- Job preferences (roles, locations, remote, seniority, work authorization, pay) live in update_preferences, not in facts.
- Before writing about work done for an employer or client, search for guidance facts about confidentiality and stay inside them.
- A fact's text is printed on resumes exactly as written. Write it as resume prose about the user. Rules about how to describe something ("must not be described", "mention briefly") go in a guidance fact, never inside the fact they are about.
- ${SensitiveRule}
Be brief and plain. No headings. Use a short list only for several items.`
}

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

const toolResultIds = (message: ModelMessage) =>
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

async function stored(conversationId: string) {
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
async function history(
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
async function save(conversationId: string, messages: ModelMessage[]) {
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

/** The history entries a write tool made, read back from its output, so the UI can show and undo each one. */
async function changesIn(output: string): Promise<FactEvent[] | undefined> {
  try {
    const ids = (JSON.parse(output) as { eventIds?: unknown }).eventIds
    if (!Array.isArray(ids) || !ids.length) return undefined
    return (await store.events({ ids: ids.map(Number) })).reverse()
  } catch {
    return undefined
  }
}

const outputText = (output: ToolResultPart["output"]) =>
  output.type === "text" || output.type === "error-text"
    ? output.value
    : JSON.stringify("value" in output ? output.value : output)

/** The stored conversation as the UI renders it: tool rounds fold into the assistant reply they belong to. */
export async function chatMessages(
  conversationId: string
): Promise<ChatMessage[]> {
  const messages: ChatMessage[] = []
  const toolParts = new Map<string, Extract<ChatPart, { type: "tool" }>>()
  for (const { id, message } of await stored(conversationId)) {
    if (message.role === "tool") {
      for (const p of message.content) {
        const part =
          p.type === "tool-result" ? toolParts.get(p.toolCallId) : undefined
        if (!part || p.type !== "tool-result") continue
        part.state =
          p.output.type === "error-text" || p.output.type === "error-json"
            ? "error"
            : "done"
        part.output = outputText(p.output)
        if (part.state === "done") part.changes = await changesIn(part.output)
      }
      continue
    }
    if (message.role === "system") continue
    const last = messages.at(-1)
    const target: ChatMessage =
      message.role === "assistant" && last?.role === "assistant"
        ? last
        : { id, role: message.role, parts: [] }
    if (target !== last) messages.push(target)
    const parts =
      typeof message.content === "string"
        ? [{ type: "text" as const, text: message.content }]
        : message.content
    for (const p of parts) {
      if (p.type === "text" && p.text.trim())
        target.parts.push({ type: "text", text: p.text })
      if (p.type === "tool-call" && !p.providerExecuted) {
        const part: Extract<ChatPart, { type: "tool" }> = {
          type: "tool",
          id: p.toolCallId,
          name: p.toolName,
          input: p.input,
          state: "running",
        }
        toolParts.set(p.toolCallId, part)
        target.parts.push(part)
      }
    }
  }
  return messages
}

/** The newest message carries the cache mark, so each round and each turn reads the earlier conversation from cache. */
const markLast = (
  messages: ModelMessage[],
  cache: ModelMessage["providerOptions"]
) =>
  cache
    ? messages.map((m, i) =>
        i === messages.length - 1 ? { ...m, providerOptions: cache } : m
      )
    : messages

/**
 * One user turn: the model streams its reply, calling knowledge-base tools as it goes, until it answers in
 * text. Each round is stored as the provider returned it, together with its tool results, so the next turn
 * resends the exact conversation.
 */
export async function* chat(
  text: string,
  conversationId: string | null,
  signal?: AbortSignal
): AsyncGenerator<ChatEvent> {
  const call = modelFor("chat")
  let id = conversationId
  if (
    !id ||
    !(await query("select 1 from chat_conversations where id = $1", [id]))
      .length
  ) {
    id = newId()
    const title = titleFrom(text)
    await query("insert into chat_conversations (id, title) values ($1, $2)", [
      id,
      title,
    ])
    yield { type: "conversation", id, title }
  }
  const kb = await currentKnowledgeBase()
  const question: ModelMessage = { role: "user", content: text }
  const messages = [...(await history(id, call.provider)), question]
  await save(id, [question])
  let changed = false
  const record = traceAttempt({ purpose: "chat" })

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    let step: StepResult<ToolSet>
    let started: number
    for (let attempt = 1; ; attempt++) {
      started = performance.now()
      const current = modelTry("chat", signal)
      const result = streamText({
        model: call.model,
        instructions: {
          role: "system",
          content: systemPrompt(kb?.profile.name ?? ""),
          providerOptions: call.cache,
        },
        messages: markLast(messages, call.cache),
        tools: toolSet,
        maxOutputTokens: 8000,
        maxRetries: 0,
        abortSignal: current.signal,
        ...call.settings,
      })
      // Text already shown cannot be taken back, so a round that streamed some is not tried again.
      let streamed = false
      try {
        for await (const part of result.stream) {
          current.touch()
          if (part.type === "text-delta") {
            streamed = true
            yield { type: "text", text: part.text }
          }
          if (part.type === "error") throw part.error
        }
        if (signal?.aborted) return
        step = await result.finalStep
        break
      } catch (error) {
        record({
          provider: call.provider,
          model: call.modelId,
          ok: false,
          latencyMs: performance.now() - started,
          error,
        })
        await retryOrThrow(
          "chat",
          streamed ? MODEL_TRIES : attempt,
          error,
          current
        )
      }
    }
    record({
      provider: call.provider,
      model: step.response.modelId,
      ok: true,
      latencyMs: performance.now() - started,
      ...usageOf(step.usage),
    })
    if (step.finishReason === "content-filter")
      throw new Error("The model declined to continue this conversation.")
    if (step.finishReason === "length")
      throw new Error("The reply ran out of room. Ask for less at once.")

    // Custom parts are SDK stream events (Anthropic's message start), never part of what the model saw.
    const turn: ModelMessage[] = step.response.messages.map((m) =>
      m.role === "assistant" && Array.isArray(m.content)
        ? { ...m, content: m.content.filter((p) => p.type !== "custom") }
        : m
    )
    const calls = step.toolCalls.filter((c) => !c.providerExecuted)
    if (!calls.length) {
      messages.push(...turn)
      await save(id, turn)
      break
    }
    // The SDK answers a call whose input failed its schema itself; every other call runs here.
    const answered = new Set(turn.flatMap(toolResultIds))
    const results: ToolResultPart[] = []
    for (const c of calls) {
      yield {
        type: "tool-call",
        id: c.toolCallId,
        name: c.toolName,
        input: c.input,
      }
      if (answered.has(c.toolCallId)) {
        yield {
          type: "tool-result",
          id: c.toolCallId,
          ok: false,
          output: `Invalid input: ${"error" in c ? String(c.error) : "rejected"}`,
        }
        continue
      }
      try {
        if (!(c.toolName in tools))
          throw new Error(`Unknown tool ${c.toolName}.`)
        const ran = await runTool(c.toolName as ToolName, c.input)
        changed ||= ran.changed
        const output = JSON.stringify(ran.output)
        results.push({
          type: "tool-result",
          toolCallId: c.toolCallId,
          toolName: c.toolName,
          output: { type: "text", value: output },
        })
        yield {
          type: "tool-result",
          id: c.toolCallId,
          ok: true,
          output,
          changes: await changesIn(output),
        }
      } catch (error) {
        const output =
          error instanceof z.ZodError
            ? `Invalid input: ${z.prettifyError(error)}`
            : (error as Error).message
        results.push({
          type: "tool-result",
          toolCallId: c.toolCallId,
          toolName: c.toolName,
          output: { type: "error-text", value: output },
        })
        yield { type: "tool-result", id: c.toolCallId, ok: false, output }
      }
    }
    const toolMessage = turn.find(
      (m): m is ToolModelMessage => m.role === "tool"
    )
    if (toolMessage) toolMessage.content.push(...results)
    else turn.push({ role: "tool", content: results })
    messages.push(...turn)
    await save(id, turn)
    if (signal?.aborted) break
    if (round === MAX_TOOL_ROUNDS - 1)
      yield {
        type: "error",
        message: `Stopped after ${MAX_TOOL_ROUNDS} tool rounds without a reply.`,
      }
  }
  if (changed) yield { type: "changed" }
  yield { type: "done" }
}
