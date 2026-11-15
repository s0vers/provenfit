export type Usage = {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

type Rates = { input: number; output: number; cacheRead: number; cacheWrite: number }
type Price = Rates & {
  /** A call whose prompt is longer than this many tokens is charged these rates for all of it. */
  long?: Rates & { over: number }
  /** A change the provider has announced: these rates apply from this day, in UTC. */
  next?: Rates & { from: string }
}

// List prices in dollars per million tokens, checked against each provider's pricing page on 13 November 2026.
// Anthropic cache writes use the 5-minute rate. OpenAI charges more for a prompt over 272,000 tokens, and
// Google charges for keeping a cache by the hour; Provenfit sends no prompt that long and keeps no cache there.
const prices: Record<string, Price> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
    long: { over: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 },
  },
  "gpt-6-astra": { input: 10, output: 50, cacheRead: 1, cacheWrite: 0 },
  "gpt-6.1-sol": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 0 },
  "gpt-6-luna": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0 },
  "gemini-4-argon": {
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 0,
    next: { from: "2026-12-01", input: 4, output: 20, cacheRead: 0.2, cacheWrite: 0 },
  },
  "gemini-3.8-flash": {
    input: 0.75,
    output: 3.75,
    cacheRead: 0.075,
    cacheWrite: 0,
    next: { from: "2027-01-01", input: 1.5, output: 7.5, cacheRead: 0.15, cacheWrite: 0 },
  },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5, cacheRead: 0.03, cacheWrite: 0 },
}

/** Dollar cost at list price, or null for a model with no known price, such as one on the user's machine. */
export function costUsd(model: string, usage: Usage, on = new Date()): number | null {
  // A gateway serves a model under its own name, such as "nghl/claude-opus-5.5" for claude-opus-5-5. The
  // list price of the model behind it is the best estimate there is; what the gateway charges is its own.
  const listed = prices[model] ?? prices[model.split("/").at(-1)!.replaceAll(".", "-")]
  if (!listed) return null
  const prompt = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
  const price =
    listed.long && prompt > listed.long.over
      ? listed.long
      : listed.next && on.toISOString() >= listed.next.from
        ? listed.next
        : listed
  return (
    (usage.inputTokens * price.input +
      usage.outputTokens * price.output +
      usage.cacheReadTokens * price.cacheRead +
      usage.cacheWriteTokens * price.cacheWrite) /
    1_000_000
  )
}

/**
 * Dollars as the user is shown them: to a tenth of a cent under ten cents, since one step can cost that little,
 * and to the cent above. Less than a tenth of a cent says so, rather than rounding to a cost of nothing.
 */
export const dollars = (usd: number) =>
  usd === 0 ? "$0" : usd < 0.001 ? "under $0.001" : `$${usd.toFixed(usd < 0.1 ? 3 : 2)}`
