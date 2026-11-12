import "server-only"

import { setTimeout as sleep } from "node:timers/promises"

import {
  APICallError,
  generateText,
  NoObjectGeneratedError,
  Output,
  type LanguageModelUsage,
  type ModelMessage,
  type UserContent,
} from "ai"
import { extractText } from "unpdf"
import type { z } from "zod"

import { modelFor, routes } from "@/lib/ai"
import { query } from "@/lib/db"
import type {
  Attempt,
  LlmPart,
  LlmRequest,
  Provider,
  Purpose,
} from "@/lib/llm-types"
import { costUsd } from "@/lib/pricing"
import { currentTask } from "@/lib/tasks"

/** Records one model call in llm_calls, where the run trace reads it, and as a usage event of the task it ran in. */
export function traceAttempt(request: { purpose: string; runId?: string }) {
  return (attempt: Attempt) => {
    const error =
      attempt.error instanceof Error
        ? attempt.error.message.slice(0, 300)
        : attempt.error
          ? String(attempt.error)
          : null
    const task = currentTask()
    const usage = {
      inputTokens: attempt.inputTokens ?? 0,
      outputTokens: attempt.outputTokens ?? 0,
      cacheReadTokens: attempt.cacheReadTokens ?? 0,
      cacheWriteTokens: attempt.cacheWriteTokens ?? 0,
      webSearches: attempt.webSearches ?? 0,
    }
    const latencyMs = Math.round(attempt.latencyMs)
    void task?.emit("usage", {
      purpose: request.purpose,
      model: attempt.model,
      ...usage,
      costUsd: costUsd(attempt.model, usage),
      latencyMs,
      ok: attempt.ok,
    })
    query(
      `insert into llm_calls (run_id, task_id, purpose, provider, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches, latency_ms, ok, error)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        request.runId ?? null,
        task?.id ?? null,
        request.purpose,
        attempt.provider,
        attempt.model,
        usage.inputTokens,
        usage.outputTokens,
        usage.cacheReadTokens,
        usage.cacheWriteTokens,
        usage.webSearches,
        latencyMs,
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

/** The newest message carries the cache mark, so each round and each turn reads the earlier conversation from cache. */
export const markLast = (
  messages: ModelMessage[],
  cache: ModelMessage["providerOptions"]
) =>
  cache
    ? messages.map((m, i) =>
        i === messages.length - 1 ? { ...m, providerOptions: cache } : m
      )
    : messages

class ModelRefusal extends Error {}

/** What a failed step is called in its error, keyed by every Purpose so a new step cannot ship without one. */
const steps: Record<Purpose, string> = {
  "extract-profile": "Reading the resume",
  "extract-facts": "Extracting facts",
  "screen-posting": "Screening postings",
  "find-conflicts": "Checking for conflicts",
  "read-posting": "Reading the posting's requirements and keywords",
  "extract-posting": "Reading the posting",
  "support-ats-keywords": "Matching the ATS keywords",
  rerank: "Reranking",
  judge: "Reviewing fit",
  write: "Writing the letter and resume",
  revise: "Revising the application",
  "edit-resume": "Editing the resume",
  "improve-ats": "Improving the ATS match",
  "check-claims": "Checking the claims",
  "web-search-jobs": "Searching the web",
  "search-plan": "Planning the titles to search for",
  chat: "Answering",
}

/**
 * One try of a model call: the task's signal, an optional caller's, and the step's timeout. touch() restarts the
 * timeout, so a streamed call that keeps sending parts times out only once the provider goes silent.
 */
export function modelTry(purpose: Purpose, caller?: AbortSignal) {
  const { timeoutMs } = routes[purpose]
  const timeout = new AbortController()
  let timer: NodeJS.Timeout | undefined
  const touch = () => {
    clearTimeout(timer)
    timer = setTimeout(
      () =>
        timeout.abort(
          new DOMException("The model call timed out.", "TimeoutError")
        ),
      timeoutMs
    )
    timer.unref()
  }
  touch()
  const stops = [currentTask()?.signal, caller].filter(
    (signal) => signal !== undefined
  )
  return {
    signal: AbortSignal.any([...stops, timeout.signal]),
    stop: stops.length ? AbortSignal.any(stops) : undefined,
    touch,
    timedOut: () => timeout.signal.aborted,
  }
}
export type ModelTry = ReturnType<typeof modelTry>

export const MODEL_TRIES = 2
const MAX_WAIT_MS = 10_000

/** How long a 429 or 5xx asks to wait, in seconds or as an HTTP date, capped at 10 s. About 2 s when it does not say. */
function waitAfter(error: APICallError) {
  const header = error.responseHeaders?.["retry-after"]
  const seconds = Number(header)
  const ms = !header
    ? NaN
    : Number.isFinite(seconds)
      ? seconds * 1000
      : Date.parse(header) - Date.now()
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), MAX_WAIT_MS) : 2000
}

/**
 * After a failed try: resolves when the call should go once more, and throws otherwise. Only a timeout, a 429 or
 * a 5xx is tried again, never a stop by the task or the caller. A 429 or 5xx waits first, as the provider asks;
 * a stop during the wait throws at once. The second failure throws a message naming the step.
 */
export async function retryOrThrow(
  purpose: Purpose,
  attempt: number,
  error: unknown,
  current: ModelTry
) {
  if (current.stop?.aborted) throw error
  const timedOut = current.timedOut()
  const status = APICallError.isInstance(error) ? error.statusCode : undefined
  if (!timedOut && status !== 429 && !(status && status >= 500)) throw error
  const message = timedOut
    ? `${steps[purpose]} timed out after ${routes[purpose].timeoutMs / 1000} s.`
    : `${steps[purpose]} failed: ${(error as Error).message}`
  if (attempt >= MODEL_TRIES) throw new Error(message, { cause: error })
  // attempt is the try about to start.
  void currentTask()?.emit("retry", { purpose, attempt: attempt + 1, message })
  if (APICallError.isInstance(error))
    await sleep(waitAfter(error), undefined, { signal: current.stop }).catch(
      () => {
        throw error
      }
    )
}

/** Runs a model call under modelTry, trying once more after a timeout, a 429 or a 5xx. The SDK itself never retries. */
export async function withRetry<T>(
  purpose: Purpose,
  call: (abortSignal: AbortSignal) => Promise<T>
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const current = modelTry(purpose)
    try {
      return await call(current.signal)
    } catch (error) {
      await retryOrThrow(purpose, attempt, error, current)
    }
  }
}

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
  const content = await userContent(request.parts, call.pdf)
  return withRetry(request.purpose, async (abortSignal) => {
    const started = performance.now()
    try {
      const result = await generateText({
        model: call.model,
        // The shared context, then the system prompt, each repeat across calls, so each is its own cache prefix.
        instructions: [request.context, request.system].flatMap((content) =>
          content
            ? [
                {
                  role: "system" as const,
                  content,
                  providerOptions: call.cache,
                },
              ]
            : []
        ),
        messages: [{ role: "user", content }],
        output: Output.object({ schema }),
        maxOutputTokens: call.maxOutputTokens,
        maxRetries: 0,
        abortSignal,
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
  })
}
