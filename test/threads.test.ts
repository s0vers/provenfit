import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"

import { checkProvider } from "@/lib/ai/check"
import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import { addMessage, generalThread, messagesIn } from "@/lib/threads"
import { reply } from "@/lib/threads/reply"

const answer = (text: string) => ({
  content: [{ type: "text" as const, text }],
  finishReason: { unified: "stop" as const, raw: undefined },
  usage: {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 5, text: 5, reasoning: 0 },
  },
  warnings: [],
})

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate threads, settings, model_calls cascade")
})

test("there is one general conversation, and its messages come back oldest first", async () => {
  const thread = await generalThread()
  expect(await generalThread()).toBe(thread)
  await addMessage(thread, "user", "first")
  await addMessage(thread, "agent", "second")
  await addMessage(thread, "user", "third")
  expect((await messagesIn(thread)).map((message) => message.text)).toEqual([
    "first",
    "second",
    "third",
  ])
  expect((await messagesIn(thread, 2)).map((message) => message.text)).toEqual(["second", "third"])
})

test("a reply stores both messages and sends the model the conversation so far", async () => {
  const model = new MockLanguageModelV4({
    doGenerate: answer('{"reply":"Tell me about your last role."}'),
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-opus-5-5" })
  const thread = await generalThread()
  await addMessage(thread, "agent", "What should I know about you?")

  await reply(thread, "I build design systems.")

  expect((await messagesIn(thread)).map((message) => [message.role, message.text])).toEqual([
    ["agent", "What should I know about you?"],
    ["user", "I build design systems."],
    ["agent", "Tell me about your last role."],
  ])
  const sent = JSON.stringify(model.doGenerateCalls[0].prompt)
  expect(sent).toContain("Provenfit: What should I know about you?")
  expect(sent).toContain("User: I build design systems.")
  const [call] = await query("select name, tier, unattended from model_calls")
  expect(call).toEqual({ name: "chat", tier: "smart", unattended: false })
})

test("when the model fails, what the user typed is still kept", async () => {
  vi.spyOn(provider, "modelFor").mockRejectedValue(
    new provider.NotConfigured("The API key is missing."),
  )
  const thread = await generalThread()
  await expect(reply(thread, "Hello")).rejects.toThrow("The API key is missing.")
  expect((await messagesIn(thread)).map((message) => message.text)).toEqual(["Hello"])
})

test("a provider choice is checked before saving, and what is wrong is named", async () => {
  const none = { provider: null, apiKey: null, baseUrl: null, models: null }
  expect(await checkProvider(none)).toEqual({ ok: false, reason: "No AI provider is chosen." })
  expect(await checkProvider({ ...none, provider: "anthropic" })).toEqual({
    ok: false,
    reason: "The API key is missing.",
  })

  const working = new MockLanguageModelV4({ doGenerate: answer("ok") })
  vi.spyOn(provider, "buildModel").mockReturnValue({ model: working, id: "claude-haiku-5-5" })
  expect(await checkProvider({ ...none, provider: "anthropic", apiKey: "sk-test" })).toEqual({
    ok: true,
  })
})
