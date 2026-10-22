import type { FactEvent } from "@/lib/domain"

export type ChatPart =
  | { type: "text"; text: string }
  | {
      type: "tool"
      id: string
      name: string
      input: unknown
      state: "running" | "done" | "error"
      output?: string
      /** What a write tool changed, one history entry per fact. */
      changes?: FactEvent[]
    }

export type ChatMessage = {
  id: string
  role: "user" | "assistant"
  parts: ChatPart[]
}

export type ChatConversation = { id: string; title: string; updatedAt: string }

/** One NDJSON line of a chat reply. `changed` means facts were written, so the page should refresh them. */
export type ChatEvent =
  | { type: "conversation"; id: string; title: string }
  | { type: "text"; text: string }
  | { type: "tool-call"; id: string; name: string; input: unknown }
  | {
      type: "tool-result"
      id: string
      ok: boolean
      output: string
      changes?: FactEvent[]
    }
  | { type: "changed" }
  | { type: "done" }
  | { type: "error"; message: string }

/** What each tool did, in the words the chat shows. */
export const toolLabels: Record<string, string> = {
  search_facts: "Searched facts",
  list_facts: "Listed facts",
  fact_history: "Read history",
  add_fact: "Added a fact",
  update_fact: "Updated a fact",
  retire_fact: "Retired a fact",
  update_preferences: "Updated preferences",
}
