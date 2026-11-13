import { APICallError, generateText } from "ai"

import { clearSetting, setSetting } from "@/lib/settings"

import { buildModel, NotConfigured, type ProviderChoice } from "./provider"

const timeoutMs = 20_000

/** Why a model call failed, in words the user can act on. */
export function reasonFor(error: unknown): string {
  if (error instanceof NotConfigured) return error.message
  if (APICallError.isInstance(error)) {
    if (error.statusCode === 401 || error.statusCode === 403)
      return "The provider did not accept that key."
    if (error.statusCode === 404) return "The provider does not know that model."
    return `The provider answered ${error.statusCode ?? "with an error"}.`
  }
  if (error instanceof Error && error.name === "TimeoutError")
    return "The provider did not answer in time."
  return "The provider could not be reached."
}

/**
 * Asks the chosen provider for one word, so a wrong key or address is found before it is saved. It uses the
 * fast tier: the answer does not matter, only that one arrives.
 */
export async function checkProvider(
  choice: ProviderChoice,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const { model } = buildModel(choice, "fast")
    await generateText({
      model,
      prompt: "Reply with the single word: ok",
      maxOutputTokens: 16,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(timeoutMs),
    })
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: reasonFor(error) }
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
