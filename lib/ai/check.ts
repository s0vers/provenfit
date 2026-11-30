import { APICallError, streamText } from "ai"

import { clearSetting, savedSecrets, setSetting } from "@/lib/settings"

import { PlainError } from "./plain"
import { hideKnownKeys, providerLabels, withoutQuery } from "./connect"
import { buildModel, tierModels, type ProviderChoice } from "./provider"

const timeoutMs = 45_000

export class NoAnswer extends Error {
  override name = "NoAnswer"
}

const said = (error: unknown) =>
  error instanceof Error ? error.message : typeof error === "string" ? error : ""

export const rateLimited = (error: unknown) =>
  (APICallError.isInstance(error) && error.statusCode === 429) ||
  /rate.?limit|too many requests|overloaded/i.test(said(error))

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
  const words = said(error).trim()
  const unreached = /fetch failed|refused|ENOTFOUND|ETIMEDOUT|network|socket/i.test(words)
  return words && !unreached
    ? `The provider answered with an error: ${words.slice(0, 200)}`
    : "The provider could not be reached."
}

export async function checkProvider(
  choice: ProviderChoice,
): Promise<{ ok: true; tried: string } | { ok: false; reason: string; tried?: string }> {
  let tried: string | undefined
  try {
    const { model, id } = buildModel(choice, "fast")
    tried = id
    const answer = streamText({
      model,
      prompt: "Reply with the single word: ok",
      maxOutputTokens: 64,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(timeoutMs),
    })
    for await (const part of answer.stream) if (part.type === "error") throw part.error
    return { ok: true, tried: id }
  } catch (error) {
    const saved = [...(await savedSecrets()), choice.apiKey ?? ""]
    const hidden = (text: string | undefined) => text && hideKnownKeys(text, saved)
    console.error("Provider check failed", {
      provider: choice.provider,
      address: choice.baseUrl && withoutQuery(choice.baseUrl),
      model: tried,
      error: hidden(error instanceof Error ? `${error.name}: ${error.message}` : String(error)),
      status: APICallError.isInstance(error) ? error.statusCode : undefined,
      answer: hidden(
        APICallError.isInstance(error) ? error.responseBody?.slice(0, 500) : undefined,
      ),
    })
    return { ok: false, reason: hidden(reasonFor(error))!, tried }
  }
}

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

const hostOf = (choice: ProviderChoice) => (choice.baseUrl ? new URL(choice.baseUrl).host : null)

export function connectedTo(choice: ProviderChoice) {
  const host = hostOf(choice)
  const where = host
    ? choice.provider === "openai-compatible"
      ? ` at ${host}`
      : ` through ${host}`
    : ""
  const models = [...new Set(Object.values(tierModels(choice) ?? {}))]
  const using = models.length ? `: ${models.join(", ")}` : ""
  return `Connected to ${providerLabels[choice.provider!]}${where}${using}.`
}

export function triedAt(choice: ProviderChoice, tried: string | undefined) {
  if (!tried) return ""
  const host = hostOf(choice)
  return ` I tried ${tried}${host ? ` at ${host}` : ""}.`
}
