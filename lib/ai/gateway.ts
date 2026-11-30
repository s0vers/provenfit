import { withoutQuery } from "./connect"
import type { ProviderChoice, Tier } from "./provider"

const timeoutMs = 15_000

const gatewayRoot = (address: string) => address.replace(/\/+$/, "").replace(/\/v1$/, "")

async function modelsAt(root: string, apiKey: string): Promise<string[]> {
  try {
    const response = await fetch(`${root}/v1/models`, {
      headers: { Authorization: `Bearer ${apiKey}`, "x-api-key": apiKey },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) return []
    const body = (await response.json()) as { data?: { id?: unknown }[] }
    return (body.data ?? []).flatMap((model) => (typeof model.id === "string" ? [model.id] : []))
  } catch {
    return []
  }
}

const family: Record<Tier, RegExp> = { smart: /opus/i, mid: /sonnet/i, fast: /haiku/i }

const version = (id: string) => (id.match(/\d+/g) ?? []).map(Number)
const newer = (a: string, b: string) => {
  const [left, right] = [version(a), version(b)]
  for (let at = 0; at < Math.max(left.length, right.length); at++)
    if ((left[at] ?? 0) !== (right[at] ?? 0)) return (right[at] ?? 0) - (left[at] ?? 0)
  return a.length - b.length
}

export async function gatewayChoice(gateway: {
  baseUrl: string
  apiKey: string
  model?: string
}): Promise<{ choice: ProviderChoice } | { missing: string }> {
  const root = gatewayRoot(gateway.baseUrl)
  const listed = await modelsAt(root, gateway.apiKey)
  console.info("Gateway models", { address: withoutQuery(root), listed })
  const plain = listed.filter((id) => !/\[[^\]]*\]$/.test(id))
  const claude = (plain.length ? plain : listed).filter((id) => /claude/i.test(id))
  const named =
    gateway.model && (!listed.length || listed.includes(gateway.model)) ? gateway.model : undefined
  const meant = named ?? gateway.model

  if (claude.length || (meant && /claude/i.test(meant))) {
    const of = (tier: Tier) =>
      named && family[tier].test(named)
        ? named
        : claude.filter((id) => family[tier].test(id)).sort(newer)[0]
    const any = named ?? claude.sort(newer)[0] ?? meant!
    const mid = of("mid") ?? of("smart") ?? any
    return {
      choice: {
        provider: "anthropic",
        apiKey: gateway.apiKey,
        baseUrl: root,
        models: { smart: of("smart") ?? mid, mid, fast: of("fast") ?? mid },
      },
    }
  }

  const model = named ?? (listed.length === 1 ? listed[0] : listed.length ? undefined : meant)
  if (!model)
    return {
      missing: listed.length
        ? `Which model should I use there? It offers ${listed.slice(0, 6).join(", ")}. Send the address, the key and the model's name together.`
        : "Which model should I use there? Send the address, the key and the model's name together.",
    }
  return {
    choice: {
      provider: "openai-compatible",
      apiKey: gateway.apiKey,
      baseUrl: `${root}/v1`,
      models: { smart: model, mid: model, fast: model },
    },
  }
}
