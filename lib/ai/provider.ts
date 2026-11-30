import { createAnthropic } from "@ai-sdk/anthropic"
import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { createOpenAI } from "@ai-sdk/openai"
import { createOpenAICompatible } from "@ai-sdk/openai-compatible"
import type { LanguageModel } from "ai"

import { PlainError } from "@/lib/ai/plain"
import { getSetting, type SettingValue } from "@/lib/settings"

export type Tier = "smart" | "mid" | "fast"

export type ProviderChoice = {
  provider: SettingValue<"provider"> | null
  apiKey: string | null
  baseUrl: string | null
  models: SettingValue<"models"> | null
}

const defaults: Record<"anthropic" | "openai" | "google", Record<Tier, string>> = {
  anthropic: { smart: "claude-opus-5-5", mid: "claude-sonnet-5-5", fast: "claude-haiku-5-5" },
  openai: { smart: "gpt-6-astra", mid: "gpt-6.1-sol", fast: "gpt-6-luna" },
  google: { smart: "gemini-4-argon", mid: "gemini-3.8-flash", fast: "gemini-3.5-flash-lite" },
}

export const tierModels = (choice: ProviderChoice): Record<Tier, string> | null =>
  choice.models ??
  (choice.provider && choice.provider !== "openai-compatible" ? defaults[choice.provider] : null)

export class NotConfigured extends PlainError {}

export function buildModel(
  choice: ProviderChoice,
  tier: Tier,
): { model: LanguageModel; id: string; queued?: boolean } {
  const { provider, apiKey, baseUrl, models } = choice
  if (!provider) throw new NotConfigured("No AI provider is chosen.")

  if (provider === "openai-compatible") {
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
  if (provider === "anthropic" && baseUrl)
    return { model: createAnthropic({ apiKey, baseURL: `${baseUrl}/v1` })(id), id, queued: true }
  return { model: create[provider]({ apiKey })(id), id }
}

export async function modelFor(tier: Tier) {
  const [provider, apiKey, baseUrl, models] = await Promise.all([
    getSetting("provider"),
    getSetting("apiKey"),
    getSetting("baseUrl"),
    getSetting("models"),
  ])
  return buildModel({ provider, apiKey, baseUrl, models }, tier)
}
