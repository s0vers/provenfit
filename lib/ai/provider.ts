import { createAnthropic } from "@ai-sdk/anthropic"
import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { createOpenAI } from "@ai-sdk/openai"
import { createOpenAICompatible } from "@ai-sdk/openai-compatible"
import type { LanguageModel } from "ai"

import { getSetting } from "@/lib/settings"

export type Tier = "smart" | "mid" | "fast"

// Reviews and chat use smart, writing and checking use mid, everything else fast.
const defaults: Record<"anthropic" | "openai" | "google", Record<Tier, string>> = {
  anthropic: { smart: "claude-opus-5-5", mid: "claude-sonnet-5-5", fast: "claude-haiku-5-5" },
  openai: { smart: "gpt-6-astra", mid: "gpt-6.1-sol", fast: "gpt-6-luna" },
  google: { smart: "gemini-4-argon", mid: "gemini-3.8-flash", fast: "gemini-3.5-flash-lite" },
}

/** The user has not finished the provider step of onboarding. The message says what is missing. */
export class NotConfigured extends Error {}

/** The model for a tier, built from the settings as they are now, so a change applies to the next call. */
export async function modelFor(tier: Tier): Promise<{ model: LanguageModel; id: string }> {
  const provider = await getSetting("provider")
  if (!provider) throw new NotConfigured("No AI provider is chosen.")
  const [apiKey, baseUrl, models] = await Promise.all([
    getSetting("apiKey"),
    getSetting("baseUrl"),
    getSetting("models"),
  ])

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
  return { model: create[provider]({ apiKey })(id), id }
}
