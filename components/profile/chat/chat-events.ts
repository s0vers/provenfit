import type { ChatEvent, ChatPart } from "@/lib/chat-types"

export type ToolPart = Extract<ChatPart, { type: "tool" }>
type Segment =
  | { kind: "text"; text: string; key: string }
  | { kind: "activity"; parts: ToolPart[]; key: string }

/** Adds one streamed event to the reply's parts: text runs on, a tool call starts, its result lands. */
export function applyEvent(parts: ChatPart[], event: ChatEvent): ChatPart[] {
  if (event.type === "text") {
    const last = parts.at(-1)
    return last?.type === "text"
      ? [...parts.slice(0, -1), { ...last, text: last.text + event.text }]
      : [...parts, { type: "text", text: event.text }]
  }
  if (event.type === "tool-call")
    return [
      ...parts,
      {
        type: "tool",
        id: event.id,
        name: event.name,
        input: event.input,
        state: "running",
      },
    ]
  if (event.type === "tool-result") {
    return parts.map((p) =>
      p.type === "tool" && p.id === event.id
        ? {
            ...p,
            state: event.ok ? "done" : "error",
            output: event.output,
            changes: event.changes,
          }
        : p
    )
  }
  if (event.type === "error")
    return [...parts, { type: "text", text: `**Stopped.** ${event.message}` }]
  return parts
}

/** Consecutive tool calls read as one block of activity between the reply's paragraphs. */
export function segments(parts: ChatPart[]): Segment[] {
  const out: Segment[] = []
  parts.forEach((part, i) => {
    const last = out.at(-1)
    if (part.type === "text")
      out.push({ kind: "text", text: part.text, key: `t${i}` })
    else if (last?.kind === "activity") last.parts.push(part)
    else out.push({ kind: "activity", parts: [part], key: part.id })
  })
  return out
}
