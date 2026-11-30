import {
  APICallError,
  jsonSchema,
  Output,
  stepCountIs,
  streamText,
  tool,
  type LanguageModelUsage,
  type ToolSet,
} from "ai"
import { z } from "zod"

import { query } from "@/lib/db/client"
import { getSetting } from "@/lib/settings"

import { assertWithinBudget } from "./budget"
import { hideKeysFromModel } from "./connect"
import { mapStrings, placeholders } from "./placeholders"
import { costUsd, type Usage } from "./prices"
import { modelFor, type Tier } from "./provider"

type Call = {
  name: string
  tier: Tier
  system?: string
  prompt: string
  timeoutMs: number
  maxOutputTokens?: number
  effort?: "low" | "medium" | "high"
  unattended: boolean
  budgetChecked?: boolean
  taskId?: string
  skill?: string
  alsoHide?: string[]
  signal?: AbortSignal
}

const outputCeiling = 8000

const effortOf = (call: Call) => call.effort ?? (call.tier === "smart" ? "medium" : "low")

function patience(call: Call, queued = false) {
  const quietMs = call.timeoutMs * (queued ? 4 : 1)
  const silence = new AbortController()
  let timer: ReturnType<typeof setTimeout>
  const heard = () => {
    clearTimeout(timer)
    timer = setTimeout(
      () => silence.abort(new DOMException("The model stopped answering.", "TimeoutError")),
      quietMs,
    )
  }
  heard()
  return {
    signal: call.signal ? AbortSignal.any([silence.signal, call.signal]) : silence.signal,
    heard,
    done: () => clearTimeout(timer),
  }
}

const usageOf = (usage: LanguageModelUsage): Usage => ({
  inputTokens: usage.inputTokenDetails.noCacheTokens ?? usage.inputTokens ?? 0,
  outputTokens: usage.outputTokens ?? 0,
  cacheReadTokens: usage.inputTokenDetails.cacheReadTokens ?? 0,
  cacheWriteTokens: usage.inputTokenDetails.cacheWriteTokens ?? 0,
})

const nothing = (): Usage => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
})

const roughTokens = (characters: number) => Math.ceil(characters / 4)

export class ProviderNotice extends Error {
  override name = "ProviderNotice"
}
const notice = /temporary server-side issue|no need to \/compact|sự cố tạm thời ở lượt này/i
const isNotice = (text: string) => text.length < 600 && notice.test(text)

const worthRetrying = (error: unknown) =>
  (error instanceof Error &&
    ["TimeoutError", "ProviderNotice", "AI_NoObjectGeneratedError"].includes(error.name)) ||
  (APICallError.isInstance(error) && error.isRetryable === true)

async function record(call: Call, model: string, usage: Usage | null, error?: unknown) {
  await query(
    `insert into model_calls
       (name, tier, model, task_id, unattended, input_tokens, output_tokens,
        cache_read_tokens, cache_write_tokens, cost_usd, error, skill)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      call.name,
      call.tier,
      model,
      call.taskId ?? null,
      call.unattended,
      usage?.inputTokens ?? 0,
      usage?.outputTokens ?? 0,
      usage?.cacheReadTokens ?? 0,
      usage?.cacheWriteTokens ?? 0,
      usage ? costUsd(model, usage) : null,
      error === undefined ? null : error instanceof Error ? error.message : String(error),
      call.skill ?? null,
    ],
  )
}

async function prepare(call: Call) {
  if (call.unattended && !call.budgetChecked) await assertWithinBudget()
  const { model, id, queued } = await modelFor(call.tier)
  const [contact, ...saved] = await Promise.all([
    getSetting("contact"),
    getSetting("apiKey"),
    getSetting("githubToken"),
    getSetting("githubRefreshToken"),
  ])
  const { hide, restore } = placeholders(contact ?? {}, call.alsoHide)
  return {
    model,
    id,
    queued,
    restore,
    hide: (text: string) => hideKeysFromModel(hide(text), saved),
  }
}

export async function generate<S extends z.ZodType>(
  call: Call & { schema: S },
): Promise<z.infer<S>> {
  const { model, id, queued, hide, restore } = await prepare(call)
  for (let attempt = 1; ; attempt++) {
    const waiting = patience(call, queued)
    try {
      const result = streamText({
        model,
        system: call.system && hide(call.system),
        prompt: hide(call.prompt),
        output: Output.object({ schema: call.schema }),
        providerOptions: { anthropic: { effort: effortOf(call) } },
        maxOutputTokens: call.maxOutputTokens ?? outputCeiling,
        maxRetries: 0,
        abortSignal: waiting.signal,
      })
      for await (const part of result.stream) {
        waiting.heard()
        if (part.type === "error") throw part.error
        if (part.type === "abort") throw waiting.signal.reason
      }
      const output = await result.output
      await record(call, id, usageOf(await result.totalUsage))
      return mapStrings(output, restore) as z.infer<S>
    } catch (error) {
      await record(call, id, null, error)
      if (attempt === 2 || !worthRetrying(error)) throw error
    } finally {
      waiting.done()
    }
  }
}

export type Callable = {
  description: string
  input: z.ZodType
  run: (input: unknown) => Promise<unknown>
}

function shownInput(input: z.ZodType) {
  const lean = (node: unknown): unknown =>
    Array.isArray(node)
      ? node.map(lean)
      : typeof node === "object" && node !== null
        ? Object.fromEntries(
            Object.entries(node)
              .filter(([key]) => key !== "pattern" && key !== "$schema")
              .map(([key, value]) => [key, lean(value)]),
          )
        : node
  return jsonSchema(lean(z.toJSONSchema(input)) as Parameters<typeof jsonSchema>[0], {
    validate: (value) => {
      const checked = input.safeParse(value)
      return checked.success
        ? { success: true, value: checked.data }
        : { success: false, error: checked.error }
    },
  })
}

const maxRounds = 6

export async function converse(
  call: Call & {
    callables: Record<string, Callable>
    onText?: (text: string) => void
    onReasoning?: (text: string) => void
    stop?: () => boolean
  },
) {
  const { model, id, queued, hide, restore } = await prepare(call)
  const tools: ToolSet = Object.fromEntries(
    Object.entries(call.callables).map(([name, callable]) => [
      name,
      tool({
        description: callable.description,
        inputSchema: shownInput(callable.input),
        execute: async (input) => mapStrings(await callable.run(mapStrings(input, restore)), hide),
      }),
    ]),
  )
  const waiting = patience(call, queued)
  const { signal } = waiting
  const system = call.system && hide(call.system)
  const prompt = hide(call.prompt)
  let written = ""
  let reasoned = ""
  const spent = nothing()
  let arrived = 0
  const readable = () => {
    const open = written.lastIndexOf("[")
    return restore(open > written.lastIndexOf("]") ? written.slice(0, open) : written)
  }
  try {
    const result = streamText({
      model,
      instructions: system
        ? {
            role: "system",
            content: system,
            ...(!queued && {
              providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
            }),
          }
        : undefined,
      prompt,
      tools,
      providerOptions: { anthropic: { effort: effortOf(call) } },
      stopWhen: [stepCountIs(maxRounds), () => call.stop?.() ?? false],
      maxOutputTokens: call.maxOutputTokens ?? outputCeiling,
      maxRetries: 0,
      abortSignal: signal,
    })
    for await (const part of result.stream) {
      waiting.heard()
      if (part.type === "text-delta") {
        written += part.text
        arrived += part.text.length
        call.onText?.(readable())
      } else if (part.type === "reasoning-delta") {
        reasoned += part.text
        arrived += part.text.length
        call.onReasoning?.(restore(reasoned))
      } else if (part.type === "finish-step") {
        const used = usageOf(part.usage)
        for (const key of Object.keys(spent) as (keyof Usage)[]) spent[key] += used[key]
        arrived = 0
      } else if (part.type === "start-step" && written) {
        written = ""
        call.onText?.("")
      } else if (part.type === "error") throw part.error
      else if (part.type === "abort") throw signal.reason
    }
    if (isNotice(written)) throw new ProviderNotice(written)
    await record(call, id, spent)
    return restore(written)
  } catch (error) {
    if (arrived) {
      spent.inputTokens += roughTokens((system?.length ?? 0) + prompt.length)
      spent.outputTokens += roughTokens(arrived)
    }
    const charged = Object.values(spent).some(Boolean)
    await record(call, id, charged ? spent : null, error)
    throw error
  } finally {
    waiting.done()
  }
}
