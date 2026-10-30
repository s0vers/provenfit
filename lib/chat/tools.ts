import "server-only"

import { tool, type ToolSet } from "ai"
import { z } from "zod"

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
import { factId } from "@/lib/rag/chunk"
import { store } from "@/lib/store"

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
export const toolSet: ToolSet = Object.fromEntries(
  Object.entries(tools).map(([name, t]) => [
    name,
    tool({ description: t.description, inputSchema: t.schema as z.ZodType }),
  ])
)

const listed = (c: Chunk) => ({
  id: c.id,
  kind: c.kind,
  title: c.title,
  status: c.status,
  ...(c.note && { note: c.note }),
})

const shown = (c: Chunk) => ({
  ...listed(c),
  source: c.source,
  updated: c.updatedAt.slice(0, 10),
  header: c.header,
  text: c.text,
})

/** The history entries a write tool made, read back from its output, so the UI can show and undo each one. */
export async function changesIn(
  output: string
): Promise<FactEvent[] | undefined> {
  try {
    const ids = (JSON.parse(output) as { eventIds?: unknown }).eventIds
    if (!Array.isArray(ids) || !ids.length) return undefined
    return (await store.events({ ids: ids.map(Number) })).reverse()
  } catch {
    return undefined
  }
}

/** Runs one tool call. Returns the text the model reads and whether any fact changed. */
export async function runTool(
  name: string,
  raw: unknown
): Promise<{ output: unknown; changed: boolean }> {
  if (!(name in tools)) throw new Error(`Unknown tool ${name}.`)
  const kb = await currentKnowledgeBase()
  if (!kb)
    throw new Error("There is no knowledge base yet. Upload a resume first.")
  switch (name as ToolName) {
    case "search_facts": {
      const input = tools.search_facts.schema.parse(raw)
      const [vector] = await embed([input.query], "RETRIEVAL_QUERY")
      const hits = await store.search(vector, input.query, input.limit ?? 6)
      const byId = new Map(kb.chunks.map((c) => [c.id, c]))
      return {
        output: hits
          .map((h) => byId.get(h.chunkId))
          .filter((c) => c !== undefined)
          .map(shown),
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
        output: facts.map(listed),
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
