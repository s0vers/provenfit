import "server-only"

import type { ToolResultPart } from "ai"

import type { ChatMessage, ChatPart } from "@/lib/chat-types"
import { stored } from "@/lib/chat/messages"
import { changesIn } from "@/lib/chat/tools"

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
