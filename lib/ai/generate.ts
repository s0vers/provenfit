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
import { mapStrings, placeholders } from "./placeholders"
import { costUsd, type Usage } from "./prices"
import { modelFor, type Tier } from "./provider"

type Call = {
  /** What the call is for, such as "review-job". It names the call in the record of what was spent. */
  name: string
  tier: Tier
  system?: string
  prompt: string
  /**
   * How long the model may stay silent. An answer is read as it is written, so a long answer that keeps
   * arriving is not cut off, and one that stops arriving is given up on after this long.
   */
  timeoutMs: number
  /**
   * The most the model may write in one answer. Left out, it is the ceiling below: high enough for a full CV,
   * and low enough that a model stuck repeating itself stops before it has cost much.
   */
  maxOutputTokens?: number
  /**
   * How hard the model thinks before it answers, where the provider lets a call say. Left out, it follows
   * the tier below. Thinking is time the user waits and tokens they pay for, so it is spent where a wrong
   * answer costs most: a review, not a chat reply or copying facts out of a document.
   */
  effort?: "low" | "medium" | "high"
  /** True for work nobody asked for just now, such as the daily search. Only this work is held to the budget. */
  unattended: boolean
  /**
   * Set by unattended work that checked the budget itself before starting a unit made of several calls, such as
   * a review. Without it the budget is checked before every unattended call, which could stop a unit half way
   * after paying for its first call.
   */
  budgetChecked?: boolean
  taskId?: string
  /** The skill the call is made in, for estimating what that skill costs. None for the conversation itself. */
  skill?: string
  /**
   * Links to hide for this call only, beside the ones the user saved. A document names links that may be other
   * people's, so they are not saved as the user's own, yet none of them reaches the provider either.
   */
  alsoHide?: string[]
  /** Aborts when the user stops the task this call runs in. */
  signal?: AbortSignal
}

const outputCeiling = 8000

const effortOf = (call: Call) => call.effort ?? (call.tier === "smart" ? "medium" : "low")

/**
 * A call ends when the model has sent nothing for the call's time, or when the user stops it, whichever comes
 * first. `heard` is called for each piece that arrives and starts the wait again.
 */
function patience(call: Call, queued = false) {
  // Measured on a real gateway, the same small request was answered in 3 seconds and in 88, with nothing
  // sent while it waited its turn. Such a provider is given four times as long before it is given up on.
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

// A provider says what a round used only when the round ends. A round cut short is counted at four characters
// a token, the usual rule of thumb, so that stopping a reply does not make it look free.
const roughTokens = (characters: number) => Math.ceil(characters / 4)

/**
 * A gateway in trouble can answer with a notice of its own, in the place of the model's words and with a
 * status that says all is well: "Temporary server-side issue on this turn — just resend. No need to /compact,
 * /clear or switch model." Taken as an answer it would be shown to the user as what the agent said, or fail
 * to parse as the value that was asked for. It is known by the phrases only such a notice uses: "just resend"
 * alone is something the agent may well say about an email. The gateway writes it in its own language too,
 * sometimes alone: "Hệ thống đang xử lý sự cố tạm thời ở lượt này." Nothing in its shape tells it from a short
 * answer, so each language it has been seen in adds its phrase here.
 */
export class ProviderNotice extends Error {
  override name = "ProviderNotice"
}
const notice = /temporary server-side issue|no need to \/compact|sự cố tạm thời ở lượt này/i
const isNotice = (text: string) => text.length < 600 && notice.test(text)

const worthRetrying = (error: unknown) =>
  (error instanceof Error &&
    // An answer that is not the value asked for is, in practice, such a notice or a cut-off reply.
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

/** What every model call starts with: the budget check, the model, and the user's contact details to hide. */
async function prepare(call: Call) {
  if (call.unattended && !call.budgetChecked) await assertWithinBudget()
  const { model, id, queued } = await modelFor(call.tier)
  const contact = (await getSetting("contact")) ?? {}
  return { model, id, queued, ...placeholders(contact, call.alsoHide) }
}

/**
 * Asks a model for one value of a given shape. It holds unattended work to the budget, hides the user's contact
 * details from the provider, tries once more after a timeout or a busy provider, and records every try.
 *
 * The answer is read as a stream although only the whole of it is used. A request that waits for a whole
 * answer holds one connection silent until the end, and gateways and proxies drop or never finish those;
 * a stream is what every provider's own clients use.
 */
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
        // Retries happen here, where each try is recorded.
        maxRetries: 0,
        abortSignal: waiting.signal,
      })
      for await (const part of result.stream) {
        waiting.heard()
        // A stream reports a failure as a part and does not throw, so it is thrown here.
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

/** Something the model may call during a conversation: a tool or a skill, by the name the model uses. */
export type Callable = {
  description: string
  input: z.ZodType
  run: (input: unknown) => Promise<unknown>
}

/**
 * A callable's input as the model is shown it. The validating pattern of an id is two hundred characters the
 * model does not need to write one, and the whole tool list is sent on every round, so patterns and the schema's
 * own address are left out. What the model sends back is still checked against the full shape.
 */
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

// A turn that needs more rounds than this is going in circles.
const maxRounds = 6

/**
 * Asks a model for a reply, letting it call the given tools and skills on the way. Contact details are hidden in
 * what the model reads, including what a tool returns, and restored in what a tool is given. There is no second
 * try: a tool that already ran may have changed something.
 *
 * The reply is read as it is written. `onText` is given the whole text of the round being written each time it
 * grows, and an empty text when a new round starts, since only the last round's text is the reply.
 */
export async function converse(
  call: Call & {
    callables: Record<string, Callable>
    onText?: (text: string) => void
    /** Given the whole of the model's reasoning so far each time it grows, for a model that shows it. */
    onReasoning?: (text: string) => void
    /** Asked after each round: true ends the reply there, before another round is paid for. */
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
  // A reply takes several rounds when the model calls tools, and each round is charged. What the finished
  // rounds used is added up here; `arrived` counts what the round being written has sent so far.
  const spent = nothing()
  let arrived = 0
  // A placeholder such as [NAME] can arrive in two pieces, so text after an unclosed bracket waits for the rest.
  const readable = () => {
    const open = written.lastIndexOf("[")
    return restore(open > written.lastIndexOf("]") ? written.slice(0, open) : written)
  }
  try {
    const result = streamText({
      model,
      // Every round of a conversation sends the instructions and the tool list again. Marking them lets a
      // provider that caches prompts charge a fraction for the repeats; the others ignore the mark.
      // A gateway is left out: the user's one charged for writing the cache on some calls and never once read
      // it back, even between the rounds of a single turn seconds apart, so the mark only cost more there.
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
      }
      // A stream reports a failure as a part and does not throw, so it is thrown here.
      else if (part.type === "error") throw part.error
      else if (part.type === "abort") throw signal.reason
    }
    if (isNotice(written)) throw new ProviderNotice(written)
    await record(call, id, spent)
    return restore(written)
  } catch (error) {
    // Words arrived, so the provider read this round's input and is charging for it and for what it wrote.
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
