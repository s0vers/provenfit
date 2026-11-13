import type { ProviderChoice, Tier } from "./provider"

const timeoutMs = 15_000

/** A gateway's address without a trailing slash or the "/v1" its endpoints start with. */
export const gatewayRoot = (address: string) => address.replace(/\/+$/, "").replace(/\/v1$/, "")

/** The models a gateway says it serves, or none when it has no list or does not answer. */
async function modelsAt(root: string, apiKey: string): Promise<string[]> {
  try {
    // Gateways differ on which header carries the key, so it is sent both ways.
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

// "nghl/claude-opus-5.5" is newer than "nghl/claude-opus-5": the numbers in a name, compared in order.
const version = (id: string) => (id.match(/\d+/g) ?? []).map(Number)
const newer = (a: string, b: string) => {
  const [left, right] = [version(a), version(b)]
  for (let at = 0; at < Math.max(left.length, right.length); at++)
    if ((left[at] ?? 0) !== (right[at] ?? 0)) return (right[at] ?? 0) - (left[at] ?? 0)
  return a.length - b.length
}

/**
 * How to reach the models behind a gateway: someone else's server that passes requests on to a provider under
 * its own model names. A gateway that serves Claude is spoken to in Anthropic's format, with its newest Opus,
 * Sonnet and Haiku as the three tiers, found in the list it publishes; the model the user named is used for
 * its own tier. Any other gateway is spoken to in OpenAI's format with the one model the user named.
 */
export async function gatewayChoice(gateway: {
  baseUrl: string
  apiKey: string
  model?: string
}): Promise<{ choice: ProviderChoice } | { missing: string }> {
  const root = gatewayRoot(gateway.baseUrl)
  const listed = await modelsAt(root, gateway.apiKey)
  console.info("Gateway models", { address: root, listed })
  // A gateway may list a model twice, once plain and once as a variant such as "[1m]" for a longer context.
  // The plain one is the model; a variant is used only when the user names it.
  const plain = listed.filter((id) => !/\[[^\]]*\]$/.test(id))
  const claude = (plain.length ? plain : listed).filter((id) => /claude/i.test(id))
  // A name the gateway does not list is a slip of the hand, and the nearest model it does list is used.
  const named =
    gateway.model && (!listed.length || listed.includes(gateway.model)) ? gateway.model : undefined
  const meant = named ?? gateway.model

  if (claude.length || (meant && /claude/i.test(meant))) {
    const of = (tier: Tier) =>
      named && family[tier].test(named)
        ? named
        : claude.filter((id) => family[tier].test(id)).sort(newer)[0]
    // A gateway that lacks a family, or has no list, uses the nearest model it does have for that tier.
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
