import { APICallError, streamText } from "ai"

import { clearSetting, setSetting } from "@/lib/settings"

import { PlainError } from "./plain"
import { buildModel, type ProviderChoice } from "./provider"

// A gateway can queue a request behind others, so the one call that tries it is given time.
const timeoutMs = 45_000

/** The model answered, but with nothing that can be shown as an answer or acted on. */
export class NoAnswer extends Error {
  override name = "NoAnswer"
}

const said = (error: unknown) =>
  error instanceof Error ? error.message : typeof error === "string" ? error : ""

/**
 * Whether the provider turned the request down because too many are being made. A gateway says so in words,
 * inside an answer whose status says all is well, as often as with the status that means it.
 */
export const rateLimited = (error: unknown) =>
  (APICallError.isInstance(error) && error.statusCode === 429) ||
  /rate.?limit|too many requests|overloaded/i.test(said(error))

/** Why a model call failed, in words the user can act on. */
export function reasonFor(error: unknown): string {
  if (error instanceof PlainError) return error.message
  if (error instanceof NoAnswer) return "The model did not do what was asked. Try again."
  if (rateLimited(error))
    return "The provider is turning requests down for now because too many are being made. Wait a minute and try again."
  if (APICallError.isInstance(error)) {
    if (error.statusCode === 401 || error.statusCode === 403)
      return "The provider did not accept that key."
    if (error.statusCode === 404) return "The provider does not know that model."
    return `The provider answered ${error.statusCode ?? "with an error"}.`
  }
  if (error instanceof Error && error.name === "ProviderNotice")
    return "The provider had a temporary problem and sent no answer. Try again."
  if (error instanceof Error && error.name === "AI_NoObjectGeneratedError")
    return "The provider's answer could not be read. Try again."
  if (error instanceof Error && error.name === "TimeoutError")
    return "The provider did not answer in time."
  // A connection that failed has nothing to say for itself. Anything else is the provider's own words, which
  // tell the user more than a guess that it could not be reached.
  const words = said(error).trim()
  const unreached = /fetch failed|refused|ENOTFOUND|ETIMEDOUT|network|socket/i.test(words)
  return words && !unreached
    ? `The provider answered with an error: ${words.slice(0, 200)}`
    : "The provider could not be reached."
}

/**
 * Asks the chosen provider for one word, so a wrong key or address is found before it is saved. It uses the
 * fast tier: the answer does not matter, only that one arrives.
 */
export async function checkProvider(
  choice: ProviderChoice,
): Promise<{ ok: true } | { ok: false; reason: string; tried?: string }> {
  let tried: string | undefined
  try {
    const { model, id } = buildModel(choice, "fast")
    tried = id
    // Read as a stream, as every later call is, so the check tries the same thing that will be used.
    const answer = streamText({
      model,
      prompt: "Reply with the single word: ok",
      maxOutputTokens: 64,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(timeoutMs),
    })
    for await (const part of answer.stream) if (part.type === "error") throw part.error
    return { ok: true }
  } catch (error) {
    // What was tried and what came back, for whoever reads the server's log. The key is never written here.
    console.error("Provider check failed", {
      provider: choice.provider,
      address: choice.baseUrl,
      model: tried,
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      status: APICallError.isInstance(error) ? error.statusCode : undefined,
      answer: APICallError.isInstance(error) ? error.responseBody?.slice(0, 500) : undefined,
    })
    return { ok: false, reason: reasonFor(error), tried }
  }
}

/** Checks a choice of model with one real call and saves it only when that call is answered. */
export async function connectProvider(choice: ProviderChoice) {
  const answered = await checkProvider(choice)
  if (!answered.ok || !choice.provider) return answered
  await setSetting("provider", choice.provider)
  if (choice.apiKey) await setSetting("apiKey", choice.apiKey)
  else await clearSetting("apiKey")
  if (choice.baseUrl) await setSetting("baseUrl", choice.baseUrl)
  else await clearSetting("baseUrl")
  if (choice.models) await setSetting("models", choice.models)
  else await clearSetting("models")
  return answered
}
