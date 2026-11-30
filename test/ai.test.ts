import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"
import { z } from "zod"

import { BudgetReached } from "@/lib/ai/budget"
import { generate } from "@/lib/ai/generate"
import { mapStrings, placeholders } from "@/lib/ai/placeholders"
import { costUsd, dollars } from "@/lib/ai/prices"
import { modelFor, NotConfigured } from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import { setSetting } from "@/lib/settings"
import { newLink } from "@/lib/settings/links"

const reply = (text: string) => ({
  content: [{ type: "text" as const, text }],
  finishReason: { unified: "stop" as const, raw: undefined },
  usage: {
    inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 500, text: 500, reasoning: 0 },
  },
  warnings: [],
})

const letter = z.object({ greeting: z.string() })
const request = {
  name: "test-call",
  tier: "mid" as const,
  schema: letter,
  prompt: "Write to Jordan Rivera at jordan@example.com or +1 (415) 555-0134.",
  timeoutMs: 5000,
}

beforeEach(async () => {
  await query("truncate settings, model_calls")
  vi.restoreAllMocks()
})

async function useMock(text: string) {
  const mock = new MockLanguageModelV4({ doGenerate: reply(text) })
  const provider = await import("@/lib/ai/provider")
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model: mock, id: "claude-sonnet-5-5" })
  return mock
}

test("contact details are swapped for placeholders and put back", () => {
  const { hide, restore } = placeholders({
    name: "Jordan Rivera",
    email: "jordan@example.com",
    phone: "+1 415 555 0134",
    links: [newLink("https://github.com/jordanr")],
  })
  const hidden = hide(
    "JORDAN RIVERA, jordan@example.com, (415) 555-0134 and +1-415-555-0134, https://github.com/jordanr",
  )
  expect(hidden).toBe("[NAME], [EMAIL], (415) 555-0134 and [PHONE], [LINK_1]")
  expect(restore("Dear [NAME], reach me at [EMAIL].")).toBe(
    "Dear Jordan Rivera, reach me at jordan@example.com.",
  )
  expect(mapStrings({ a: ["[NAME]"], n: 1 }, restore)).toEqual({ a: ["Jordan Rivera"], n: 1 })
})

test("a known model is priced and an unknown one is not", () => {
  const usage = { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0 }
  expect(costUsd("claude-sonnet-5-5", usage)).toBeCloseTo(0.007)
  expect(costUsd("llama-on-my-laptop", usage)).toBeNull()
})

test("a cost is shown to a tenth of a cent, and one smaller says so, never as $0.000", () => {
  const atsCheck = costUsd("claude-haiku-5-5", {
    inputTokens: 2500,
    outputTokens: 150,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  })!
  expect(dollars(atsCheck)).toBe("under $0.001")
  expect(dollars(0.0094)).toBe("$0.009")
  expect(dollars(0.041)).toBe("$0.041")
  expect(dollars(1.234)).toBe("$1.23")
  expect(dollars(0)).toBe("$0")
})

test("a long prompt and an announced price change are charged at their own rates", () => {
  const prompt = (inputTokens: number) => ({
    inputTokens,
    outputTokens: 1000,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  })
  expect(costUsd("claude-haiku-5-5", prompt(100_000))).toBeCloseTo(0.0105)
  expect(costUsd("claude-haiku-5-5", prompt(100_001))).toBeCloseTo(0.0525, 4)
  const before = new Date("2026-11-30T23:59:59Z")
  const after = new Date("2026-12-01T00:00:00Z")
  expect(costUsd("gemini-4-argon", prompt(1000), before)).toBeCloseTo(0.012)
  expect(costUsd("gemini-4-argon", prompt(1000), after)).toBeCloseTo(0.024)
})

test("the model comes from settings, and a missing piece is named", async () => {
  await expect(modelFor("fast")).rejects.toThrow(NotConfigured)
  await setSetting("provider", "anthropic")
  await expect(modelFor("fast")).rejects.toThrow("The API key is missing.")
  await setSetting("apiKey", "sk-test-not-a-real-key")
  expect((await modelFor("fast")).id).toBe("claude-haiku-5-5")

  await setSetting("models", { smart: "big", mid: "middle", fast: "small" })
  expect((await modelFor("fast")).id).toBe("small")

  await setSetting("provider", "openai-compatible")
  await expect(modelFor("fast")).rejects.toThrow("The server address is missing.")
})

test("a call hides contact details from the model, restores them, and records its cost", async () => {
  await setSetting("contact", { name: "Jordan Rivera", email: "jordan@example.com" })
  const mock = await useMock('{"greeting":"Dear [NAME]"}')

  const result = await generate({ ...request, unattended: false })

  expect(result).toEqual({ greeting: "Dear Jordan Rivera" })
  const sent = JSON.stringify(mock.doGenerateCalls[0].prompt)
  expect(sent).toContain("[NAME]")
  expect(sent).not.toContain("Jordan")
  expect(sent).not.toContain("jordan@example.com")

  const [call] = await query("select name, tier, model, unattended, cost_usd from model_calls")
  expect(call).toEqual({
    name: "test-call",
    tier: "mid",
    model: "claude-sonnet-5-5",
    unattended: false,
    cost_usd: "0.0070",
  })
})

test("a call still runs with links stored before they had kinds, and hides them", async () => {
  await query("insert into settings (key, value) values ('contact', $1)", [
    JSON.stringify({ links: ["github.com/jordanr", "you.dev"] }),
  ])
  const mock = await useMock('{"greeting":"See [LINK_2]"}')

  const result = await generate({ ...request, prompt: "My site is you.dev.", unattended: false })

  expect(result).toEqual({ greeting: "See you.dev" })
  expect(JSON.stringify(mock.doGenerateCalls[0].prompt)).not.toContain("you.dev")
})

test("a key in a document or page is never sent to a model, the saved one whatever its shape", async () => {
  const gatewayKey = "Gw7long0unshaped0gateway0secret"
  await setSetting("apiKey", gatewayKey)
  const mock = await useMock('{"greeting":"Hello"}')
  const openaiKey = "sk-a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q"
  const prompt = `Read this document: keys ${openaiKey}, AIza${"x9".repeat(18)} and ${gatewayKey}. Job 1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed.`

  await generate({ ...request, prompt, unattended: false })

  const sent = JSON.stringify(mock.doGenerateCalls[0].prompt)
  expect(sent).not.toContain(openaiKey.slice(7))
  expect(sent).not.toContain("x9".repeat(18))
  expect(sent).not.toContain(gatewayKey)
  expect(sent).toContain("1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed")
})

test("unattended work stops at the budget, and work the user asked for does not", async () => {
  await useMock('{"greeting":"Hello"}')

  await expect(generate({ ...request, unattended: true })).rejects.toThrow(
    "No daily budget is set.",
  )

  await setSetting("dailyBudgetUsd", 0.01)
  await generate({ ...request, unattended: true })
  await generate({ ...request, unattended: true })
  await expect(generate({ ...request, unattended: true })).rejects.toThrow(BudgetReached)

  await expect(generate({ ...request, unattended: false })).resolves.toEqual({ greeting: "Hello" })
})

test("a link is hidden however it is written, and never inside another word or address", () => {
  const { hide, restore } = placeholders({
    links: [newLink("https://www.you.dev/"), newLink("github.com/you")],
  })
  const cases = {
    "see you.dev": "see [LINK_1]",
    "see www.you.dev/ today": "see [LINK_1] today",
    "see HTTP://You.Dev.": "see [LINK_1].",
    "see you.dev/blog": "see [LINK_1]/blog",
    "code at https://github.com/you": "code at [LINK_2]",
    "write to jobs@you.dev": "write to jobs@you.dev",
    "see sub.you.dev": "see sub.you.dev",
    "see you.devices": "see you.devices",
    "see github.com/young": "see github.com/young",
    "see my-you.dev": "see my-you.dev",
  }
  for (const [text, hidden] of Object.entries(cases)) expect(hide(text), text).toBe(hidden)
  expect(restore("see [LINK_1] or [LINK_1]/blog")).toBe(
    "see https://www.you.dev/ or https://www.you.dev/blog",
  )
  expect(restore("code at [LINK_2]/quill")).toBe("code at github.com/you/quill")
})

test("a link written with its query is put back once, not with its query twice", () => {
  const profile = "https://www.linkedin.com/in/x?originalSubdomain=uk"
  const { hide, restore } = placeholders({}, [profile])
  const hidden = hide(`See ${profile} today`)
  expect(hidden).toBe("See [LINK_1] today")
  expect(restore(hidden)).toBe(`See ${profile} today`)
})

test("an email on the domain of a link is hidden whole, not as a link inside it", () => {
  const { hide } = placeholders({ email: "me@you.dev", links: [newLink("you.dev")] })
  expect(hide("Write to me@you.dev or see you.dev")).toBe("Write to [EMAIL] or see [LINK_1]")
})
