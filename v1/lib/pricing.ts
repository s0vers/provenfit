type Price = {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  perSearch: number
}

const ANTHROPIC_SEARCH = 10 / 1000
const OPENAI_SEARCH = 10 / 1000
// Gemini 3 and later bill each grounding query after 5,000 free a month; the estimate ignores the free allowance.
const GOOGLE_SEARCH = 14 / 1000

/**
 * List prices in dollars per million tokens, as of October 2026. Anthropic cache writes use the 5-minute rate,
 * the only TTL Provenfit sends; OpenAI and Gemini cache on their own and bill no writes. Gemini 4 Argon rises to
 * 4 / 20 / 0.2 on 2026-12-01 and Gemini 3.8 Flash to 1.5 / 7.5 / 0.15 on 2027-01-01.
 */
const PRICES: Record<string, Price> = {
  "claude-opus-5-5": {
    input: 4,
    output: 20,
    cacheRead: 0.2,
    cacheWrite: 5,
    perSearch: ANTHROPIC_SEARCH,
  },
  "claude-opus-5": {
    input: 5,
    output: 25,
    cacheRead: 0.5,
    cacheWrite: 6.25,
    perSearch: ANTHROPIC_SEARCH,
  },
  "claude-opus-4-8": {
    input: 5,
    output: 25,
    cacheRead: 0.5,
    cacheWrite: 6.25,
    perSearch: ANTHROPIC_SEARCH,
  },
  "claude-sonnet-5-5": {
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 2.5,
    perSearch: ANTHROPIC_SEARCH,
  },
  "claude-haiku-5-5": {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
    perSearch: ANTHROPIC_SEARCH,
  },
  "gpt-6-astra": {
    input: 10,
    output: 50,
    cacheRead: 1,
    cacheWrite: 0,
    perSearch: OPENAI_SEARCH,
  },
  "gpt-6.1-sol": {
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 0,
    perSearch: OPENAI_SEARCH,
  },
  "gpt-6-luna": {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0,
    perSearch: OPENAI_SEARCH,
  },
  "gemini-4-argon": {
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 0,
    perSearch: GOOGLE_SEARCH,
  },
  "gemini-3.8-flash": {
    input: 0.75,
    output: 3.75,
    cacheRead: 0.075,
    cacheWrite: 0,
    perSearch: GOOGLE_SEARCH,
  },
  "gemini-3.5-flash-lite": {
    input: 0.3,
    output: 2.5,
    cacheRead: 0.03,
    cacheWrite: 0,
    perSearch: GOOGLE_SEARCH,
  },
}

export type Usage = {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  webSearches: number
}

/**
 * Dollar cost at list price, or null for a model missing from the table rather than a wrong number. Models served
 * through an OpenAI-compatible endpoint are priced by that endpoint, so they are usually unpriced here.
 */
export function costUsd(model: string, usage: Usage): number | null {
  const price = PRICES[model]
  if (!price) return null
  const tokens =
    usage.inputTokens * price.input +
    usage.outputTokens * price.output +
    usage.cacheReadTokens * price.cacheRead +
    usage.cacheWriteTokens * price.cacheWrite
  return tokens / 1_000_000 + usage.webSearches * price.perSearch
}
