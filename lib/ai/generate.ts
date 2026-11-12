import { APICallError, generateText, Output, type LanguageModelUsage } from "ai"
import type { z } from "zod"

import { query } from "@/lib/db/client"
import { getSetting } from "@/lib/settings"

import { assertWithinBudget } from "./budget"
import { mapStrings, placeholders } from "./placeholders"
import { costUsd, type Usage } from "./prices"
import { modelFor, type Tier } from "./provider"

type Request<S extends z.ZodType> = {
  /** What the call is for, such as "review-job". It names the call in the record of what was spent. */
  name: string
  tier: Tier
  schema: S
  system?: string
  prompt: string
  timeoutMs: number
  /** True for work nobody asked for just now, such as the daily search. Only this work is held to the budget. */
  unattended: boolean
  taskId?: string
}

const usageOf = (usage: LanguageModelUsage): Usage => ({
  inputTokens: usage.inputTokenDetails.noCacheTokens ?? usage.inputTokens ?? 0,
  outputTokens: usage.outputTokens ?? 0,
  cacheReadTokens: usage.inputTokenDetails.cacheReadTokens ?? 0,
  cacheWriteTokens: usage.inputTokenDetails.cacheWriteTokens ?? 0,
})

const worthRetrying = (error: unknown) =>
  (error instanceof Error && error.name === "TimeoutError") ||
  (APICallError.isInstance(error) && error.isRetryable === true)

async function record(
  request: Request<z.ZodType>,
  model: string,
  usage: Usage | null,
  error?: unknown,
) {
  await query(
    `insert into model_calls
       (name, tier, model, task_id, unattended, input_tokens, output_tokens,
        cache_read_tokens, cache_write_tokens, cost_usd, error)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      request.name,
      request.tier,
      model,
      request.taskId ?? null,
      request.unattended,
      usage?.inputTokens ?? 0,
      usage?.outputTokens ?? 0,
      usage?.cacheReadTokens ?? 0,
      usage?.cacheWriteTokens ?? 0,
      usage ? costUsd(model, usage) : null,
      error === undefined ? null : error instanceof Error ? error.message : String(error),
    ],
  )
}

/**
 * The one way to call a model. It holds unattended work to the budget, hides the user's contact details from the
 * provider, tries once more after a timeout or a busy provider, and records every try with its cost.
 */
export async function generate<S extends z.ZodType>(request: Request<S>): Promise<z.infer<S>> {
  if (request.unattended) await assertWithinBudget()
  const { model, id } = await modelFor(request.tier)
  const { hide, restore } = placeholders((await getSetting("contact")) ?? {})

  for (let attempt = 1; ; attempt++) {
    try {
      const result = await generateText({
        model,
        system: request.system && hide(request.system),
        prompt: hide(request.prompt),
        output: Output.object({ schema: request.schema }),
        // Retries happen here, where each try is recorded.
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(request.timeoutMs),
      })
      await record(request, id, usageOf(result.usage))
      return mapStrings(result.output, restore) as z.infer<S>
    } catch (error) {
      await record(request, id, null, error)
      if (attempt === 2 || !worthRetrying(error)) throw error
    }
  }
}
