import type { ProviderChoice } from "./provider"

// This file is read by the browser too, to hide a key in the message the user just sent, so it holds only
// rules about text and reaches for nothing on the server.

type Hosted = "anthropic" | "openai" | "google"

// How each provider's keys start. Anthropic's also start with "sk-", so it is tried before OpenAI's.
const shapes: [Hosted, RegExp][] = [
  ["anthropic", /\bsk-ant-[\w-]{20,}/],
  ["google", /\bAIza[\w-]{30,}/],
  ["openai", /\bsk-[\w-]{20,}/],
]
// A provider named in words, for a key that does not say whose it is.
const named: [Hosted, RegExp][] = [
  ["anthropic", /\b(?:anthropic|claude)\b/i],
  ["openai", /\b(?:openai|chatgpt|gpt)\b/i],
  ["google", /\b(?:google|gemini)\b/i],
]
// Long, unbroken and with a digit: a secret, whoever issued it.
const secret = /(?<![\w/.-])(?=[\w-]*\d)[\w-]{24,}(?![\w/.-])/
const address = /\bhttps?:\/\/[^\s"'<>]+/i

export const providerLabels: Record<NonNullable<ProviderChoice["provider"]>, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  "openai-compatible": "your own model server",
}

/** How GitHub's tokens look. One is a secret too, and is shortened in the conversation the same way. */
export const githubToken = /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/

const keyIn = (text: string) =>
  text.match(githubToken)?.[0] ??
  shapes.map(([, shape]) => text.match(shape)?.[0]).find(Boolean) ??
  text.match(secret)?.[0]

const every = (shape: RegExp, text: string) => text.match(new RegExp(shape.source, "g")) ?? []

/**
 * A message with every key in it shortened to its first and last characters, as it is stored and shown. A key
 * that has a known shape is found wherever it is, an address included, since a token is often pasted inside
 * one. Anything else long and unbroken is only a secret outside an address, where a long path is not one.
 */
export function hideKeys(text: string) {
  const outside = text.replace(new RegExp(address.source, "gi"), " ")
  const keys = new Set([
    ...every(githubToken, text),
    ...shapes.flatMap(([, shape]) => every(shape, text)),
    ...every(secret, outside),
  ])
  // Longest first, so a key that contains another is shortened whole.
  return [...keys]
    .sort((a, b) => b.length - a.length)
    .reduce((hidden, key) => hidden.replaceAll(key, `${key.slice(0, 7)}…${key.slice(-4)}`), text)
}

/** The model a local server serves: named after the word "model", or the one other word in the message. */
function modelIn(rest: string) {
  const said = rest.match(/\bmodel(?:\s+name)?(?:\s+is|\s+called)?[\s:=]+["'`]?([\w.:/-]+)/i)?.[1]
  if (said) return said
  const words = rest.split(/[\s,;]+/).filter((word) => /^[a-z0-9][\w.:/-]*$/i.test(word))
  if (words.length === 1) return words[0]
  // In a sentence, a model name is the word with a version in it: llama3.3, qwen2.5:7b.
  return words.findLast((word) => /\d/.test(word))
}

/**
 * The model a user describes in their own words: a pasted key, whose shape says which provider it is for, or
 * the address and model name of a server of their own. Read here, by rule, because no model can be asked
 * before one is connected, and so that a key is never sent to one. `missing` says what to ask for.
 */
export function providerIn(
  text: string,
):
  | { choice: ProviderChoice }
  | { gateway: { baseUrl: string; apiKey: string; model?: string } }
  | { missing: string }
  | null {
  const baseUrl = text.match(address)?.[0].replace(/[.,;)]+$/, "") ?? null
  const rest = text.replace(address, " ")
  const apiKey = keyIn(rest) ?? null

  if (baseUrl) {
    const model = modelIn(apiKey ? rest.replaceAll(apiKey, " ") : rest)
    // An address that needs a key is someone's gateway. What it serves is asked of the gateway itself.
    if (apiKey) return { gateway: { baseUrl, apiKey, model } }
    if (!model)
      return {
        missing: "Which model should I use there? Send the address and the model's name together.",
      }
    return {
      choice: {
        provider: "openai-compatible",
        apiKey: null,
        baseUrl,
        // A local server serves one model, so it stands in for all three tiers.
        models: { smart: model, mid: model, fast: model },
      },
    }
  }
  if (!apiKey) return null
  const provider =
    shapes.find(([, shape]) => shape.test(apiKey))?.[0] ??
    named.find(([, name]) => name.test(rest))?.[0]
  if (!provider)
    return {
      missing:
        "Which provider is that key for: Anthropic, OpenAI or Google? Send the key again with its name.",
    }
  return { choice: { provider, apiKey, baseUrl: null, models: null } }
}
