import { createAnthropic } from "@ai-sdk/anthropic"
import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { createOpenAI } from "@ai-sdk/openai"
import { createOpenAICompatible } from "@ai-sdk/openai-compatible"
import type { LanguageModel } from "ai"

import { PlainError } from "@/lib/ai/plain"
import { getSetting, type SettingValue } from "@/lib/settings"

export type Tier = "smart" | "mid" | "fast"

/** What the user chose in settings. It is passed in whole when a choice is tested before it is saved. */
export type ProviderChoice = {
  provider: SettingValue<"provider"> | null
  apiKey: string | null
  baseUrl: string | null
  models: SettingValue<"models"> | null
}

// Reviews and chat use smart, writing and checking use mid, everything else fast.
const defaults: Record<"anthropic" | "openai" | "google", Record<Tier, string>> = {
  anthropic: { smart: "claude-opus-5-5", mid: "claude-sonnet-5-5", fast: "claude-haiku-5-5" },
  openai: { smart: "gpt-6-astra", mid: "gpt-6.1-sol", fast: "gpt-6-luna" },
  google: { smart: "gemini-4-argon", mid: "gemini-3.8-flash", fast: "gemini-3.5-flash-lite" },
}

/** The user has not finished the provider step of onboarding. The message says what is missing. */
export class NotConfigured extends PlainError {}

/** The model a choice gives for a tier, or NotConfigured naming the piece that is missing. */
export function buildModel(
  choice: ProviderChoice,
  tier: Tier,
): { model: LanguageModel; id: string; queued?: boolean } {
  const { provider, apiKey, baseUrl, models } = choice
  if (!provider) throw new NotConfigured("No AI provider is chosen.")

  if (provider === "openai-compatible") {
    // A local server has no fixed model names, and many need no key.
    if (!baseUrl) throw new NotConfigured("The server address is missing.")
    if (!models) throw new NotConfigured("The model names are missing.")
    const server = createOpenAICompatible({
      name: "openai-compatible",
      baseURL: baseUrl,
      apiKey: apiKey ?? undefined,
    })
    return { model: server(models[tier]), id: models[tier] }
  }

  if (!apiKey) throw new NotConfigured("The API key is missing.")
  const id = models?.[tier] ?? defaults[provider][tier]
  const create = {
    anthropic: createAnthropic,
    openai: createOpenAI,
    google: createGoogleGenerativeAI,
  }
  // A gateway speaks Anthropic's format at its own address, with the key in the same header Anthropic uses,
  // which is how gateways tell Claude's own clients to connect.
  if (provider === "anthropic" && baseUrl)
    // A gateway shares its capacity among its users, so a request may wait its turn before it is answered.
    return { model: createAnthropic({ apiKey, baseURL: `${baseUrl}/v1` })(id), id, queued: true }
  return { model: create[provider]({ apiKey })(id), id }
}

/** The model for a tier, built from the settings as they are now, so a change applies to the next call. */
export async function modelFor(tier: Tier) {
  const [provider, apiKey, baseUrl, models] = await Promise.all([
    getSetting("provider"),
    getSetting("apiKey"),
    getSetting("baseUrl"),
    getSetting("models"),
  ])
  return buildModel({ provider, apiKey, baseUrl, models }, tier)
}
