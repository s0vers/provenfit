import "server-only"

import {
  generateText,
  NoObjectGeneratedError,
  Output,
  type LanguageModelUsage,
  type UserContent,
} from "ai"
import { extractText } from "unpdf"
import type { z } from "zod"

import { modelFor } from "@/lib/ai"
import { query } from "@/lib/db"
import type { Attempt, LlmPart, LlmRequest, Provider } from "@/lib/llm-types"

/** Records one model call in llm_calls, where the run trace reads it. */
export function traceAttempt(request: { purpose: string; runId?: string }) {
  return (attempt: Attempt) => {
    const error =
      attempt.error instanceof Error
        ? attempt.error.message.slice(0, 300)
        : attempt.error
          ? String(attempt.error)
          : null
    query(
      `insert into llm_calls (run_id, purpose, provider, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches, latency_ms, ok, error)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        request.runId ?? null,
        request.purpose,
        attempt.provider,
        attempt.model,
        attempt.inputTokens ?? 0,
        attempt.outputTokens ?? 0,
        attempt.cacheReadTokens ?? 0,
        attempt.cacheWriteTokens ?? 0,
        attempt.webSearches ?? 0,
        Math.round(attempt.latencyMs),
        attempt.ok,
        error,
      ]
    ).catch((error: Error) =>
      console.warn(`Could not record the model call: ${error.message}`)
    )
  }
}

/** Each billing category on its own, since uncached input, cache writes, and cache reads are priced differently. */
export const usageOf = (usage: LanguageModelUsage) => ({
  inputTokens: usage.inputTokenDetails.noCacheTokens ?? usage.inputTokens ?? 0,
  outputTokens: usage.outputTokens ?? 0,
  cacheReadTokens: usage.inputTokenDetails.cacheReadTokens ?? 0,
  cacheWriteTokens: usage.inputTokenDetails.cacheWriteTokens ?? 0,
})

class ModelRefusal extends Error {}

/** A structured call that ended without a usable object, explained by why the model stopped. */
export function explainFailure(error: unknown) {
  if (!NoObjectGeneratedError.isInstance(error)) return error
  if (error.finishReason === "length")
    return new Error("The model ran out of output tokens.")
  if (error.finishReason === "content-filter")
    return new ModelRefusal("The model declined this request.")
  return new Error("The model returned output that did not match the schema.", {
    cause: error,
  })
}

async function userContent(
  parts: LlmPart[],
  readsPdf: boolean
): Promise<UserContent> {
  return Promise.all(
    parts.map(async (p) => {
      if (p.type === "text") return { type: "text" as const, text: p.text }
      if (readsPdf)
        return {
          type: "file" as const,
          data: p.data,
          mediaType: "application/pdf",
        }
      const { text } = await extractText(
        new Uint8Array(Buffer.from(p.data, "base64")),
        { mergePages: true }
      )
      return { type: "text" as const, text }
    })
  )
}

/**
 * One structured call on the configured provider. There is deliberately no second provider: a failed call fails
 * visibly instead of quietly coming back from a different model. Anthropic's server-side refusal fallback on Opus
 * and Sonnet stays within the same provider.
 */
export async function generateJson<S extends z.ZodType>(
  schema: S,
  request: LlmRequest
): Promise<{ value: z.infer<S>; model: string; provider: Provider }> {
  const call = modelFor(request.purpose)
  const record = traceAttempt(request)
  const started = performance.now()
  try {
    const result = await generateText({
      model: call.model,
      // The shared context, then the system prompt, each repeat across calls, so each is its own cache prefix.
      instructions: [request.context, request.system].flatMap((content) =>
        content
          ? [{ role: "system" as const, content, providerOptions: call.cache }]
          : []
      ),
      messages: [
        { role: "user", content: await userContent(request.parts, call.pdf) },
      ],
      output: Output.object({ schema }),
      maxOutputTokens: call.maxOutputTokens,
      maxRetries: 3,
      ...call.settings,
    })
    const model = result.response.modelId
    if (result.finishReason === "content-filter") {
      record({
        provider: call.provider,
        model,
        ok: false,
        latencyMs: performance.now() - started,
        error: "The model declined this request.",
        ...usageOf(result.usage),
      })
      throw new ModelRefusal("The model declined this request.")
    }
    record({
      provider: call.provider,
      model,
      ok: true,
      latencyMs: performance.now() - started,
      ...usageOf(result.usage),
    })
    return {
      value: result.output as z.infer<S>,
      model,
      provider: call.provider,
    }
  } catch (error) {
    if (error instanceof ModelRefusal) throw error
    const failure = explainFailure(error)
    record({
      provider: call.provider,
      model: call.modelId,
      ok: false,
      latencyMs: performance.now() - started,
      error: failure,
      ...(NoObjectGeneratedError.isInstance(error) &&
        error.usage &&
        usageOf(error.usage)),
    })
    throw failure
  }
}
