import "server-only"

import {
  anthropic,
  type AnthropicLanguageModelOptions,
} from "@ai-sdk/anthropic"
import { google, type GoogleProviderMetadata } from "@ai-sdk/google"
import {
  openai,
  type OpenAILanguageModelResponsesOptions,
} from "@ai-sdk/openai"
import { createOpenAICompatible } from "@ai-sdk/openai-compatible"
import type { LanguageModel, StepResult, SystemModelMessage, ToolSet } from "ai"

import type { Provider, Purpose } from "@/lib/llm-types"

type Tier = "smart" | "mid" | "fast"
type Effort = "low" | "medium" | "high" | "xhigh" | "max"
type ProviderOptions = NonNullable<SystemModelMessage["providerOptions"]>
export type Steps = StepResult<ToolSet>[]

type Route = {
  tier: Tier
  effort: Effort
  /** Pins the step to one model id instead of its tier, for evals. */
  model?: string
  /** Output budget, thinking included; 16,000 unless a step needs more. */
  maxOutputTokens?: number
  /** How long one try may take before it is aborted and tried once more. */
  timeoutMs: number
}

/**
 * The tier and effort each step runs on. A change here is a cost and quality decision; measure it first.
 * Reviews stay on the smart tier because cheaper models scored postings too generously.
 *
 * Timeouts are the p99 of successful calls in llm_calls (2026-10-21 to 10-30) × 1.5, rounded up to 15 s, with a
 * 30 s floor. The p99 and call count follow each step.
 */
export const routes: Record<Purpose, Route> = {
  // 14.4 s, 32 calls
  "extract-profile": { tier: "fast", effort: "low", timeoutMs: 30_000 },
  // 33 calls, most from the extract eval on other models; the 6 real uploads on mid took up to 34.6 s, so 45 s.
  "extract-facts": { tier: "mid", effort: "low", timeoutMs: 45_000 },
  // 11.0 s, 306 calls, so the floor. The search eval's pre-screen, logged as extract-facts until #59.
  "screen-posting": { tier: "mid", effort: "low", timeoutMs: 30_000 },
  // 9.9 s, 27 calls
  "find-conflicts": { tier: "fast", effort: "low", timeoutMs: 30_000 },
  // New: one call in place of extract-requirements (10.7 s, 44 calls) and extract-ats-keywords (11.5 s, 84 calls),
  // so their summed p99 × 1.5, rounded up.
  "read-posting": { tier: "fast", effort: "low", timeoutMs: 45_000 },
  // 10.4 s, 12 calls
  "extract-posting": { tier: "fast", effort: "low", timeoutMs: 30_000 },
  // 7.3 s, 99 calls. The fast tier missed a keyword the profile shows in 2 of 6 runs; mid found all of them and invented none.
  "support-ats-keywords": { tier: "mid", effort: "low", timeoutMs: 30_000 },
  // 19.6 s, 43 calls
  rerank: { tier: "fast", effort: "low", timeoutMs: 30_000 },
  // 38.7 s, 296 calls
  judge: { tier: "smart", effort: "low", timeoutMs: 60_000 },
  // 57.7 s, 116 calls, most on fast at high. Writer eval, 2 trials of 4 applications: p90 48 s on mid at low against
  // 139 s on fast at high, flag rate within noise (2/61 vs 3/98).
  write: { tier: "mid", effort: "low", timeoutMs: 90_000 },
  // 30.2 s, 110 calls
  revise: { tier: "mid", effort: "low", timeoutMs: 60_000 },
  // 54.2 s, 75 calls
  "edit-resume": { tier: "mid", effort: "low", timeoutMs: 90_000 },
  // Not measured yet. Like revise, it writes a few passages rather than the whole resume, so it takes revise's.
  "improve-ats": { tier: "mid", effort: "low", timeoutMs: 60_000 },
  // 51.4 s, 306 calls. It lists every claim with a verdict and a reason, and ran out at 16,000 tokens on a long
  // letter and resume.
  "check-claims": {
    tier: "mid",
    effort: "low",
    maxOutputTokens: 32000,
    timeoutMs: 90_000,
  },
  // 54.3 s, 28 calls, per search across its rounds; the timeout covers one round.
  "web-search-jobs": { tier: "fast", effort: "high", timeoutMs: 90_000 },
  // 4.8 s, only 2 calls, so the floor.
  "search-plan": { tier: "fast", effort: "low", timeoutMs: 30_000 },
  // 14.2 s, 54 calls, per streamed round. For chat it is an idle timeout: each streamed part restarts it, so a
  // long answer runs on, and only 30 s of silence stops it.
  chat: { tier: "smart", effort: "low", timeoutMs: 30_000 },
}

type WebSearch = {
  tools: (
    model: string,
    limits: { searches: number; fetches: number }
  ) => ToolSet
  /** Searches billed across one call's steps. */
  count: (steps: Steps) => number
  /** Everything the searches and page reads returned. A posting's link must appear in it to be kept. */
  evidence: (steps: Steps) => Promise<string>
}

type ProviderSpec = {
  /** Env vars that select this provider when AI_PROVIDER is unset. The first is the one a setup message asks for. */
  keys: string[]
  defaults: Record<Tier, string> | null
  model: (id: string) => LanguageModel
  /** Effort, plus the provider's own options for one step. */
  settings: (
    model: string,
    effort: Effort,
    purpose: Purpose
  ) => { reasoning?: Effort; providerOptions?: ProviderOptions }
  /** Marks a repeated prefix for prompt caching. Providers without it cache repeated prefixes on their own. */
  cache?: ProviderOptions
  /** Whether the model reads a PDF itself. Otherwise it gets the PDF's text. */
  pdf: boolean
  webSearch: WebSearch | null
}

const env = (name: string) => process.env[name]?.trim() || undefined

const isHaiku = (model: string) => model.includes("haiku")

const toolEvidence = async (steps: Steps) =>
  JSON.stringify(
    steps.flatMap((s) =>
      s.content.filter((p) => p.type === "tool-result" || p.type === "source")
    )
  ).toLowerCase()

const countToolCalls = (name: string) => (steps: Steps) =>
  steps
    .flatMap((s) => s.content)
    .filter((p) => p.type === "tool-call" && p.toolName === name).length

const googleMetadata = (step: StepResult<ToolSet>) =>
  step.providerMetadata?.google as GoogleProviderMetadata | undefined

/** Google grounding links point at a redirect; the page behind it is what a posting's link must match. */
async function resolveGoogleRedirect(url: string) {
  try {
    const parsed = new URL(url)
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !== "vertexaisearch.cloud.google.com"
    )
      return url
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    })
    return response.headers.get("location") ?? url
  } catch {
    return url
  }
}

const providers: Record<Provider, ProviderSpec> = {
  anthropic: {
    keys: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"],
    defaults: {
      smart: "claude-opus-5-5",
      mid: "claude-sonnet-5-5",
      fast: "claude-haiku-5-5",
    },
    model: (id) => anthropic(id),
    settings: (model, effort, purpose) => ({
      providerOptions: {
        anthropic: {
          effort,
          // Reasoning blocks are bound to everything before them: a conversation whose earlier prompt changed
          // drops its old reasoning instead of failing.
          ...(purpose === "chat" && {
            thinking: {
              type: "adaptive",
              blockBinding: { prefixMismatchBehavior: "drop_block" },
            },
          }),
          // Opus and Sonnet retry a refused turn on Anthropic's fallback model. Haiku has none, so a refusal fails the step.
          ...(purpose !== "chat" &&
            purpose !== "web-search-jobs" &&
            !isHaiku(model) && { fallbacks: "default" }),
        } satisfies AnthropicLanguageModelOptions,
      },
    }),
    cache: { anthropic: { cacheControl: { type: "ephemeral" } } },
    pdf: true,
    webSearch: {
      // The dynamic-filtering tool versions run only on Opus and Sonnet; Haiku takes the basic ones.
      tools: (model, { searches, fetches }) =>
        isHaiku(model)
          ? {
              web_search: anthropic.tools.webSearch_20250305({
                maxUses: searches,
              }),
              web_fetch: anthropic.tools.webFetch_20250910({
                maxUses: fetches,
              }),
            }
          : {
              web_search: anthropic.tools.webSearch_20260209({
                maxUses: searches,
              }),
              web_fetch: anthropic.tools.webFetch_20260209({
                maxUses: fetches,
              }),
            },
      count: countToolCalls("web_search"),
      evidence: toolEvidence,
    },
  },
  openai: {
    keys: ["OPENAI_API_KEY"],
    defaults: { smart: "gpt-6-astra", mid: "gpt-6.1-sol", fast: "gpt-6-luna" },
    model: (id) => openai(id),
    // An effort alone would also ask for detailed reasoning summaries, which nothing here reads. OpenAI keeps
    // Responses API requests by default; store: false keeps your resume off its servers, and the encrypted
    // reasoning travels with each request instead so tool loops still work.
    settings: (_model, effort) => ({
      providerOptions: {
        openai: {
          reasoningEffort: effort,
          reasoningSummary: null,
          store: false,
          include: ["reasoning.encrypted_content"],
        } satisfies OpenAILanguageModelResponsesOptions,
      },
    }),
    pdf: true,
    webSearch: {
      tools: () => ({ web_search: openai.tools.webSearch({}) }),
      count: countToolCalls("web_search"),
      evidence: toolEvidence,
    },
  },
  google: {
    keys: ["GOOGLE_GENERATIVE_AI_API_KEY"],
    defaults: {
      smart: "gemini-4-argon",
      mid: "gemini-3.8-flash",
      fast: "gemini-3.5-flash-lite",
    },
    model: (id) => google(id),
    settings: (_model, effort) => ({ reasoning: effort }),
    pdf: true,
    webSearch: {
      tools: () => ({
        google_search: google.tools.googleSearch({}),
        url_context: google.tools.urlContext({}),
      }),
      count: (steps) =>
        steps.reduce(
          (n, s) =>
            n +
            (googleMetadata(s)?.groundingMetadata?.webSearchQueries?.length ??
              0),
          0
        ),
      evidence: async (steps) => {
        const opened = steps.flatMap(
          (s) =>
            googleMetadata(s)
              ?.urlContextMetadata?.urlMetadata?.filter(
                (u) => u.urlRetrievalStatus === "URL_RETRIEVAL_STATUS_SUCCESS"
              )
              .map((u) => u.retrievedUrl) ?? []
        )
        const searched = steps.flatMap((s) =>
          s.sources.flatMap((source) =>
            source.sourceType === "url" ? [source.url] : []
          )
        )
        return (
          await Promise.all([...opened, ...searched].map(resolveGoogleRedirect))
        )
          .join("\n")
          .toLowerCase()
      },
    },
  },
  "openai-compatible": {
    keys: ["AI_BASE_URL"],
    defaults: null,
    model: (id) =>
      createOpenAICompatible({
        name: "openai-compatible",
        baseURL: env("AI_BASE_URL") ?? "",
        apiKey: env("AI_API_KEY"),
        includeUsage: true,
        supportsStructuredOutputs: true,
      })(id),
    // Local servers reject or ignore reasoning settings model by model, so each model keeps its own default.
    settings: () => ({}),
    pdf: false,
    webSearch: null,
  },
}

export const providerLabels: Record<Provider, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google Gemini",
  "openai-compatible": "OpenAI-compatible endpoint",
}

const providerIds = Object.keys(providers) as Provider[]

type AiSetup =
  | {
      ok: true
      provider: Provider
      models: Record<Tier, string>
      webSearch: boolean
    }
  | { ok: false; problem: string }

/**
 * Which provider and models this instance runs on, read from the environment:
 * - AI_PROVIDER picks anthropic, openai, google, or openai-compatible. Unset, the first provider with a key wins,
 *   in that order (ANTHROPIC_API_KEY or ANTHROPIC_AUTH_TOKEN, OPENAI_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY, AI_BASE_URL).
 * - openai-compatible (OpenRouter, Ollama, LM Studio) reads AI_BASE_URL and an optional AI_API_KEY, and has no
 *   default models: a tier without its own AI_MODEL_* takes the first one set of SMART, MID, FAST.
 * - AI_MODEL_SMART, AI_MODEL_MID, and AI_MODEL_FAST override a tier's default model.
 */
export function aiSetup(): AiSetup {
  const chosen = env("AI_PROVIDER")
  if (chosen && !providerIds.includes(chosen as Provider)) {
    return {
      ok: false,
      problem: `AI_PROVIDER is "${chosen}". Set it to anthropic, openai, google, or openai-compatible.`,
    }
  }
  const provider =
    (chosen as Provider | undefined) ??
    providerIds.find((id) => providers[id].keys.some(env))
  if (!provider) {
    return {
      ok: false,
      problem:
        "No model provider is set up. Add ANTHROPIC_API_KEY, OPENAI_API_KEY, or GOOGLE_GENERATIVE_AI_API_KEY to .env, or set AI_PROVIDER=openai-compatible and AI_BASE_URL for OpenRouter, Ollama, or LM Studio.",
    }
  }
  const spec = providers[provider]
  if (!spec.keys.some(env))
    return {
      ok: false,
      problem: `AI_PROVIDER is ${provider}, but ${spec.keys[0]} is not set. Add it to .env.`,
    }

  const set = {
    smart: env("AI_MODEL_SMART"),
    mid: env("AI_MODEL_MID"),
    fast: env("AI_MODEL_FAST"),
  }
  const first = set.smart ?? set.mid ?? set.fast
  const defaults =
    spec.defaults ?? (first && { smart: first, mid: first, fast: first })
  if (!defaults) {
    return {
      ok: false,
      problem:
        "An OpenAI-compatible endpoint has no default models. Set AI_MODEL_SMART to a model id it serves, and AI_MODEL_MID and AI_MODEL_FAST for the cheaper steps.",
    }
  }
  return {
    ok: true,
    provider,
    models: {
      smart: set.smart ?? defaults.smart,
      mid: set.mid ?? defaults.mid,
      fast: set.fast ?? defaults.fast,
    },
    webSearch: spec.webSearch !== null,
  }
}

/** Everything one step's model call needs. Throws the setup problem, so a missing key fails the step visibly. */
export function modelFor(purpose: Purpose) {
  const setup = aiSetup()
  if (!setup.ok) throw new Error(setup.problem)
  const spec = providers[setup.provider]
  const route = routes[purpose]
  const modelId = route.model ?? setup.models[route.tier]
  return {
    provider: setup.provider,
    modelId,
    model: spec.model(modelId),
    settings: spec.settings(modelId, route.effort, purpose),
    maxOutputTokens: route.maxOutputTokens ?? 16000,
    timeoutMs: route.timeoutMs,
    cache: spec.cache,
    pdf: spec.pdf,
    webSearch: spec.webSearch,
  }
}
