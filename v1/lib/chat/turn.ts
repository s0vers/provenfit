import "server-only"

import {
  streamText,
  type ModelMessage,
  type ToolModelMessage,
  type ToolResultPart,
  type StepResult,
  type ToolSet,
} from "ai"
import { z } from "zod"

import { modelFor } from "@/lib/ai"
import type { ChatEvent } from "@/lib/chat-types"
import {
  history,
  openConversation,
  save,
  toolResultIds,
} from "@/lib/chat/messages"
import { systemPrompt } from "@/lib/chat/system-prompt"
import { changesIn, runTool, toolSet } from "@/lib/chat/tools"
import { currentKnowledgeBase } from "@/lib/knowledge"
import {
  markLast,
  MODEL_TRIES,
  modelTry,
  retryOrThrow,
  traceAttempt,
  usageOf,
} from "@/lib/llm"

const MAX_TOOL_ROUNDS = 8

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
  const { id, title } = await openConversation(conversationId, text)
  if (title !== undefined) yield { type: "conversation", id, title }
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
        const ran = await runTool(c.toolName, c.input)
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
