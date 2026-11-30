import type { ProviderChoice } from "./provider"

type Hosted = "anthropic" | "openai" | "google"

const keyShapes: [Hosted, RegExp][] = [
  ["anthropic", /\bsk-ant-[\w-]{20,}/],
  ["google", /\bAIza[\w-]{30,}/],
  ["openai", /\bsk-[\w-]{20,}/],
]
const named: [Hosted, RegExp][] = [
  ["anthropic", /\b(?:anthropic|claude)\b/i],
  ["openai", /\b(?:openai|chatgpt|gpt)\b/i],
  ["google", /\b(?:google|gemini)\b/i],
]
const secret = /(?<![\w/.-])(?=[\w-]*\d)[\w-]{24,}(?![\w/.-])/
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i
const address = /\bhttps?:\/\/[^\s"'<>]+/i

export const providerLabels: Record<NonNullable<ProviderChoice["provider"]>, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  "openai-compatible": "your own model server",
}

export const githubToken = /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/

const keyIn = (text: string) =>
  text.match(githubToken)?.[0] ??
  keyShapes.map(([, shape]) => text.match(shape)?.[0]).find(Boolean) ??
  text.match(secret)?.[0]

const every = (shape: RegExp, text: string) => text.match(new RegExp(shape.source, "g")) ?? []

export const shortened = (key: string) => `${key.slice(0, 7)}…${key.slice(-4)}`

const shorten = (text: string, keys: string[]) =>
  [...new Set(keys)]
    .sort((a, b) => b.length - a.length)
    .reduce((hidden, key) => hidden.replaceAll(key, shortened(key)), text)

const shapedKeys = (text: string) => [
  ...every(githubToken, text),
  ...keyShapes.flatMap(([, shape]) => every(shape, text)),
]

export function hideKeys(text: string) {
  const outside = text.replace(new RegExp(address.source, "gi"), " ")
  const unshaped = every(secret, outside).filter((word) => !uuid.test(word))
  return shorten(text, [...shapedKeys(text), ...unshaped])
}

export const withoutQuery = (address: string) => address.replace(/[?#].*$/, "")

export const savedKeyLength = 12

export function hideKnownKeys(text: string, saved: string[]) {
  const known = saved.filter((key) => key.length >= savedKeyLength)
  return shorten(text, [...shapedKeys(text), ...known])
}

function modelIn(rest: string) {
  const said = rest.match(/\bmodel(?:\s+name)?(?:\s+is|\s+called)?[\s:=]+["'`]?([\w.:/-]+)/i)?.[1]
  if (said) return said
  const words = rest.split(/[\s,;]+/).filter((word) => /^[a-z0-9][\w.:/-]*$/i.test(word))
  if (words.length === 1) return words[0]
  return words.findLast((word) => /\d/.test(word))
}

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
        models: { smart: model, mid: model, fast: model },
      },
    }
  }
  if (!apiKey) return null
  const provider =
    keyShapes.find(([, shape]) => shape.test(apiKey))?.[0] ??
    named.find(([, name]) => name.test(rest))?.[0]
  if (!provider)
    return {
      missing:
        "Which provider is that key for: Anthropic, OpenAI or Google? Send the key again with its name.",
    }
  return { choice: { provider, apiKey, baseUrl: null, models: null } }
}

const fewWords = 8
const apiRoot = /^https?:\/\/[^/?#\s]+(?:\/(?:[\w.-]+\/)*(?:v\d+|api))?\/?$/i

export function replacesProvider(text: string) {
  const found = providerIn(text)
  if (!found || "missing" in found) return false
  const key = "gateway" in found ? found.gateway.apiKey : found.choice.apiKey
  if (!key || githubToken.test(key)) return false
  if (!("gateway" in found)) return shapedKeys(key).length > 0
  if (!apiRoot.test(found.gateway.baseUrl)) return false
  const rest = text.replace(address, " ").replace(key, " ").split(/\s+/).filter(Boolean)
  return rest.length <= fewWords
}
