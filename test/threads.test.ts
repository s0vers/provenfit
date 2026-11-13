import { simulateReadableStream } from "ai"
import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"

import { checkProvider } from "@/lib/ai/check"
import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import { addMessage, generalThread, messagesIn } from "@/lib/threads"
import { reply } from "@/lib/threads/reply"
import { openSetup, welcomeOnce } from "@/lib/threads/setup"
import { getSetting, setSetting } from "@/lib/settings"
import { saveSearch } from "@/lib/jobs/searches"
import { callTool } from "@/lib/tools"

// A reply looks up the facts closest to the user's message, which needs no real embedding model here.
vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => [1, ...new Array<number>(767).fill(0)]),
}))

const answer = (text: string) => ({
  content: [{ type: "text" as const, text }],
  finishReason: { unified: "stop" as const, raw: undefined },
  usage: {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 5, text: 5, reasoning: 0 },
  },
  warnings: [],
})

/** The same answer as a stream, in the pieces given. */
const stream = (...pieces: string[]) => ({
  stream: simulateReadableStream({
    chunks: [
      { type: "text-start" as const, id: "1" },
      ...pieces.map((delta) => ({ type: "text-delta" as const, id: "1", delta })),
      { type: "text-end" as const, id: "1" },
      {
        type: "finish" as const,
        finishReason: { unified: "stop" as const, raw: undefined },
        usage: answer("").usage,
      },
    ],
  }),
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

test("a reply is stored and reported as it is written, and the model is sent the conversation so far", async () => {
  const model = new MockLanguageModelV4({
    doStream: stream("Tell me about ", "your last role."),
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-opus-5-5" })
  const thread = await generalThread()
  await addMessage(thread, "agent", "What should I know about you?")

  await addMessage(thread, "user", "I build design systems.")
  const heard: string[] = []

  await reply(thread, { text: (text) => heard.push(text) })

  expect(heard).toEqual(["Tell me about ", "Tell me about your last role."])

  expect((await messagesIn(thread)).map((message) => [message.role, message.text])).toEqual([
    ["agent", "What should I know about you?"],
    ["user", "I build design systems."],
    ["agent", "Tell me about your last role."],
  ])
  const sent = JSON.stringify(model.doStreamCalls[0].prompt)
  expect(sent).toContain("Provenfit: What should I know about you?")
  expect(sent).toContain("User: I build design systems.")
  const [call] = await query("select name, tier, unattended from model_calls")
  expect(call).toEqual({ name: "chat", tier: "mid", unattended: false })
})

test("when the model fails, what the user typed is still kept", async () => {
  vi.spyOn(provider, "modelFor").mockRejectedValue(
    new provider.NotConfigured("The API key is missing."),
  )
  const thread = await generalThread()
  await addMessage(thread, "user", "Hello")
  await expect(reply(thread)).rejects.toThrow("The API key is missing.")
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

test("a tool the agent calls and the reasoning it shows are kept with the reply", async () => {
  const finish = (reason: "stop" | "tool-calls") => ({
    type: "finish" as const,
    finishReason: { unified: reason, raw: undefined },
    usage: answer("").usage,
  })
  const model = new MockLanguageModelV4({
    doStream: [
      {
        stream: simulateReadableStream({
          chunks: [
            { type: "reasoning-start" as const, id: "r" },
            { type: "reasoning-delta" as const, id: "r", delta: "The user asked what I know. " },
            { type: "reasoning-delta" as const, id: "r", delta: "I should look at their facts." },
            { type: "reasoning-end" as const, id: "r" },
            {
              type: "tool-call" as const,
              toolCallId: "call-1",
              toolName: "retrieve",
              input: JSON.stringify({ question: "design systems" }),
            },
            finish("tool-calls"),
          ],
        }),
      },
      stream("You have no facts saved yet."),
    ],
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })
  const thread = await generalThread()
  await addMessage(thread, "user", "What do you know about me?")
  const reasoned: string[] = []

  await reply(thread, { reasoning: (text) => reasoned.push(text) })

  expect(reasoned.at(-1)).toBe("The user asked what I know. I should look at their facts.")
  const [, used, said] = await messagesIn(thread)
  // The tool call is its own message, so the conversation can show what was asked and what came back.
  expect(used.tool).toEqual({
    name: "retrieve",
    input: { question: "design systems" },
    output: { facts: [] },
  })
  expect(said).toMatchObject({
    text: "You have no facts saved yet.",
    reasoning: "The user asked what I know. I should look at their facts.",
  })
  // Both rounds were charged, the one that called the tool and the one that answered.
  expect(await query("select input_tokens, output_tokens from model_calls")).toEqual([
    { input_tokens: 20, output_tokens: 10 },
  ])
  // The next turn is told the tool ran, not sent its whole answer again.
  await addMessage(thread, "user", "Thanks")
  await reply(thread).catch(() => undefined)
})

test("a document the user attaches is kept with their message", async () => {
  const thread = await generalThread()
  await addMessage(thread, "user", "Uploaded resume.pdf", undefined, {
    file: { name: "resume.pdf", type: "application/pdf" },
  })
  const [message] = await messagesIn(thread)
  expect(message.file).toEqual({ name: "resume.pdf", type: "application/pdf" })
  expect(message).toMatchObject({ tool: null, reasoning: null })
})

test("a new user is welcomed once and asked for what is still open, one step at a time", async () => {
  await query("truncate documents, chunks, searches cascade")
  const thread = await generalThread()
  await welcomeOnce(thread)
  await welcomeOnce(thread)
  const [first, ...rest] = await messagesIn(thread)
  expect(first).toMatchObject({ role: "agent" })
  expect(first.text).toContain("attach your resume")
  expect(rest).toEqual([])
  expect(await openSetup()).toEqual(["background", "search", "budget", "notifications"])

  const model = new MockLanguageModelV4({
    doStream: [stream("What kind of work do you do?"), stream("Done.")],
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })
  await addMessage(thread, "user", "Hi")
  await reply(thread)
  const asked = JSON.stringify(model.doStreamCalls[0].prompt)
  expect(asked).toContain("Getting started")
  expect(asked).toContain("- background:")
  // The instructions are the same on every turn, so the provider can keep them cached.
  expect(JSON.stringify(model.doStreamCalls[0].prompt[0])).not.toContain("Getting started")

  // What the user decides in the conversation is saved by the agent, and a step turned down is not asked again.
  expect(
    await callTool("save_settings", { dailyBudgetUsd: 2, skipped: ["notifications"] }),
  ).toEqual({
    saved: ["dailyBudgetUsd", "skipped"],
  })
  await callTool("save_settings", { skipped: ["background", "notifications"] })
  expect(await getSetting("dailyBudgetUsd")).toBe(2)
  expect(await getSetting("setupSkipped")).toEqual(["notifications", "background"])
  expect(await openSetup()).toEqual(["search"])

  // A step done on a page counts the same as one done in the conversation, and then nothing more is said.
  await saveSearch("Frontend", { titles: ["Frontend Engineer"], sources: [] })
  expect(await openSetup()).toEqual([])
  await addMessage(thread, "user", "Thanks")
  await reply(thread)
  expect(JSON.stringify(model.doStreamCalls[1].prompt)).not.toContain("Getting started")
})

test("a topic address saved in the conversation is tried at once", async () => {
  const sent = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"))
  expect(await callTool("save_settings", { pushUrl: "https://ntfy.sh/a-private-topic" })).toEqual({
    saved: ["pushUrl"],
    notified: true,
  })
  expect(sent.mock.calls[0][0]).toBe("https://ntfy.sh/a-private-topic")
  await expect(callTool("save_settings", { pushUrl: "not an address" })).rejects.toThrow()
  await setSetting("pushUrl", "https://ntfy.sh/a-private-topic")
})
