import { simulateReadableStream } from "ai"
import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"

import { doWithJob, editMessage, retryReply, sendMessage, type Sent } from "@/app/actions"
import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import { setSetting } from "@/lib/settings"
import { addMessage, messagesIn, newThread } from "@/lib/threads"
import { watchTask } from "@/lib/worker/tasks"

// Server actions run outside a request here, where Next has no cache to revalidate.
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`)
  },
}))
// A reply looks up the facts closest to the user's message, which needs no real embedding model here.
vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => [1, ...new Array<number>(767).fill(0)]),
}))

/** A model that answers every turn with these words, as a stream. */
function answering(text: string) {
  const model = new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start" as const, id: "1" },
          { type: "text-delta" as const, id: "1", delta: text },
          { type: "text-end" as const, id: "1" },
          {
            type: "finish" as const,
            finishReason: { unified: "stop" as const, raw: undefined },
            usage: {
              inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 5, text: 5, reasoning: 0 },
            },
          },
        ],
      }),
    }),
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })
  return model
}

const words = (text: string) => {
  const form = new FormData()
  form.set("text", text)
  return form
}

/** Waits for the task an action started to end, so nothing it writes lands after the next test's truncate. */
const ended = (sent: Sent) =>
  new Promise<void>((resolve) => {
    if (!sent.taskId) return resolve()
    void watchTask(sent.taskId, (event) => event.type === "end" && resolve())
  })

const said = async (chat: string) =>
  (await messagesIn(chat)).map((message) => [message.role, message.text])

const chats = async () => (await query("select id from threads")).length

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate threads, tasks, settings, model_calls cascade")
})

test("a first message before a model is connected makes one chat holding it and then the answer", async () => {
  const sent = await sendMessage(null, words("hi"))

  expect(sent.chat).toBeDefined()
  expect(await chats()).toBe(1)
  expect(await said(sent.chat!)).toEqual([
    ["user", "hi"],
    ["agent", expect.stringContaining("can't answer until a model is connected")],
  ])
})

test("a message sent in a new chat makes the chat, and the reply carries on in it", async () => {
  await setSetting("provider", "anthropic")
  answering("Here are three jobs.")

  const sent = await sendMessage(null, words("Find me frontend jobs."))
  await ended(sent)

  expect(sent).toEqual({ chat: expect.any(String), taskId: expect.any(String) })
  expect(await said(sent.chat!)).toEqual([
    ["user", "Find me frontend jobs."],
    ["agent", "Here are three jobs."],
  ])
})

test("an action in a chat that was deleted says so and stores nothing", async () => {
  await setSetting("provider", "anthropic")
  const gone = crypto.randomUUID()

  expect(await sendMessage(gone, words("Hello?"))).toEqual({ error: "That chat was deleted." })
  expect(await retryReply(gone)).toEqual({ error: "That chat was deleted." })
  expect(await chats()).toBe(0)
})

test("a job button for a job that is gone makes no chat", async () => {
  await setSetting("provider", "anthropic")

  const sent = await doWithJob(null, "resume", "Frontend", crypto.randomUUID())

  expect(sent).toEqual({ error: "That job could not be found." })
  expect(await chats()).toBe(0)
})

test("Try again and Edit act only on the chat they are pressed in", async () => {
  await setSetting("provider", "anthropic")
  answering("Again.")
  const [one, two] = [await newThread("general", ""), await newThread("general", "")]
  for (const chat of [one, two]) {
    await addMessage(chat, "user", "First question")
    await addMessage(chat, "agent", "First answer")
  }

  await ended(await retryReply(one))
  expect(await said(one)).toEqual([
    ["user", "First question"],
    ["agent", "Again."],
  ])
  expect(await said(two)).toEqual([
    ["user", "First question"],
    ["agent", "First answer"],
  ])

  const [asked] = await messagesIn(one)
  await ended(await editMessage(one, asked.id, words("Second question")))
  expect(await said(one)).toEqual([
    ["user", "Second question"],
    ["agent", "Again."],
  ])
  expect(await said(two)).toEqual([
    ["user", "First question"],
    ["agent", "First answer"],
  ])
})
