import { simulateReadableStream } from "ai"
import { MockLanguageModelV4 } from "ai/test"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import {
  askAboutNode,
  connectOffered,
  declineOffered,
  connectGithubInChat,
  declineHeld,
  deleteChat,
  discuss,
  doWithJob,
  editMessage,
  goAhead,
  mergeNode,
  notAFit,
  notProof,
  readLink,
  renameChat,
  renameNode,
  retryFromHere,
  retireFacts,
  saveProvider,
  moveEntryFact,
  showEntry,
  retryReply,
  saveWhereICanWork,
  sayInJobChat,
  sendMessage,
  stopWork,
  setHidden,
  setSpellings,
  type Sent,
} from "@/app/actions"
import { PlainError } from "@/lib/ai/plain"
import * as provider from "@/lib/ai/provider"
import * as dbClient from "@/lib/db/client"
import { query } from "@/lib/db/client"
import * as githubRead from "@/lib/github/read"
import * as skillsModule from "@/lib/skills"
import { changeLinks, getSetting, setSetting } from "@/lib/settings"
import { readBase } from "@/lib/knowledge/entries"
import { addFact, listFacts } from "@/lib/knowledge/facts"
import { ingest } from "@/lib/knowledge/ingest"
import { refreshMap } from "@/lib/knowledge/map"
import { addMessage, listThreads, messagesIn, newThread } from "@/lib/threads"
import { lastEnd, startTask, watchTask } from "@/lib/worker/tasks"

vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`)
  },
}))
vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => [1, ...new Array<number>(767).fill(0)]),
}))

const streamOf = (text: string) => ({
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
})

function answering(text: string, name: () => Promise<string | null> = async () => null) {
  const replies = new MockLanguageModelV4({ doStream: async () => streamOf(text) })
  const namer = new MockLanguageModelV4({
    doStream: async () => streamOf(JSON.stringify({ name: await name() })),
  })
  vi.spyOn(provider, "modelFor").mockImplementation(async (tier) =>
    tier === "fast"
      ? { model: namer, id: "claude-haiku-5-5" }
      : { model: replies, id: "claude-sonnet-5-5" },
  )
  namers.push(namer)
  return { replies, namer }
}

const namers: MockLanguageModelV4[] = []
afterEach(async () => {
  const asked = namers.reduce((sum, namer) => sum + namer.doStreamCalls.length, 0)
  await vi.waitFor(async () => expect(await namings()).toBeGreaterThanOrEqual(asked))
  namers.length = 0
})

const words = (text: string) => {
  const form = new FormData()
  form.set("text", text)
  return form
}

const ended = (sent: Sent) =>
  new Promise<void>((resolve) => {
    if (!sent.taskId) return resolve()
    void watchTask(sent.taskId, (event) => event.type === "end" && resolve())
  })

const said = async (chat: string) =>
  (await messagesIn(chat)).map((message) => [message.role, message.text])

const chats = async () => (await query("select id from threads")).length

const titleOf = async (chat: string) =>
  (await query<{ title: string }>("select title from threads where id = $1", [chat]))[0].title

const namings = async () =>
  (await query("select 1 from model_calls where name = 'name-thread'")).length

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

test("a message sent before a model is connected waits for a task already running in its chat", async () => {
  const chat = await newThread("general", "")
  const { promise: held, resolve: release } = Promise.withResolvers<void>()
  const taskId = await startTask("skill", chat, () => held, String)

  expect(await sendMessage(chat, words("hi"))).toEqual({
    error: "Provenfit is still working on the last message.",
  })
  expect(await said(chat)).toEqual([])
  release()
  await ended({ taskId })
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

  const sent = await doWithJob(null, "resume", crypto.randomUUID())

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

test("Try again from here keeps what the failed turn did and shows it to the model with its output", async () => {
  await setSetting("provider", "anthropic")
  const { replies } = answering("The page says hello.")
  const chat = await newThread("general", "")
  await addMessage(chat, "user", "What does example.com say?")
  await addMessage(chat, "agent", "", undefined, {
    tool: { name: "fetch_page", input: { url: "https://example.com" }, output: "Hello" },
  })
  await addMessage(chat, "agent", "Let me read")

  await ended(await retryFromHere(chat))
  expect(await said(chat)).toEqual([
    ["user", "What does example.com say?"],
    ["agent", ""],
    ["agent", "The page says hello."],
  ])
  const asked = JSON.stringify(replies.doStreamCalls[0].prompt)
  expect(asked).toContain(
    JSON.stringify('[used fetch_page with {"url":"https://example.com"}: Hello]').slice(1, -1),
  )
  expect(asked).not.toContain("Let me read")
})

async function waitingForGo(state: "waiting" | "approved" = "waiting") {
  const chat = await newThread("general", "")
  const jobId = "00000000-0000-4000-8000-0000000000aa"
  await addMessage(chat, "user", "Write a resume for it")
  await addMessage(chat, "agent", "", undefined, {
    tool: {
      name: "build_resume",
      input: { jobId, again: false },
      held: { usd: 0.04, about: "Frontend Engineer at Quillstack", state },
    },
  })
  const card = {
    kind: "build_resume" as const,
    jobId,
    title: "Frontend Engineer",
    company: "Quillstack",
    document: { sections: [] },
    removed: [],
  }
  const ran = vi.spyOn(skillsModule, "runSkill").mockResolvedValue(card)
  return { chat, jobId, card, ran }
}

test("Go runs the held step with its input, puts its card where it waited, and finishes the turn", async () => {
  await setSetting("provider", "anthropic")
  const { replies } = answering("Your resume is ready.")
  const { chat, jobId, card, ran } = await waitingForGo()

  await ended(await goAhead(chat))
  expect(ran).toHaveBeenCalledWith("build_resume", { jobId, again: false }, expect.anything())
  const [, written, said] = await messagesIn(chat)
  expect(written.result).toEqual(card)
  expect(written.tool).toEqual({ name: "build_resume", input: { jobId, again: false } })
  expect(said.text).toBe("Your resume is ready.")
  expect(replies.doStreamCalls).toHaveLength(1)
  expect(await goAhead(chat)).toEqual({ chat, error: "That step is no longer waiting." })
})

test("Cancel says no to the held step, with no task and no model", async () => {
  const { chat, ran } = await waitingForGo()
  expect(await declineHeld(chat)).toEqual({ chat })
  const [, held] = await messagesIn(chat)
  expect(held.tool?.held?.state).toBe("declined")
  expect(ran).not.toHaveBeenCalled()
  expect(await query("select 1 from tasks")).toEqual([])
  expect(await query("select 1 from model_calls")).toEqual([])
})

test("a Go cut off before its step ran is finished by Try again from here", async () => {
  await setSetting("provider", "anthropic")
  answering("Done.")
  const { chat, card, ran } = await waitingForGo("approved")
  await ended(await retryFromHere(chat))
  expect(ran).toHaveBeenCalledOnce()
  const [, written] = await messagesIn(chat)
  expect(written.result).toEqual(card)
})

test("a step stopped after Go reads Stopped, and Continue runs it again with no second Go", async () => {
  await setSetting("provider", "anthropic")
  answering("Done.")
  const { chat, card, ran } = await waitingForGo()
  const { promise: started, resolve: begun } = Promise.withResolvers<void>()
  ran.mockImplementationOnce(async (_name, _input, context) => {
    begun()
    await new Promise((_, refuse) =>
      context?.signal?.addEventListener("abort", () => refuse(context.signal!.reason)),
    )
    throw new Error("unreachable")
  })

  const sent = await goAhead(chat)
  await started
  await stopWork(sent.taskId!)
  await ended(sent)

  const [, stopped] = await messagesIn(chat)
  expect(stopped.tool?.held?.state).toBe("stopped")
  expect(stopped.result).toBeNull()

  await ended(await retryFromHere(chat))
  expect(ran).toHaveBeenCalledTimes(2)
  const [, written] = await messagesIn(chat)
  expect(written.result).toEqual(card)
})

test("Stop after Go stops every step that waited on that Go, and Continue runs them all", async () => {
  await setSetting("provider", "anthropic")
  answering("Done.")
  const { chat, jobId, card, ran } = await waitingForGo()
  await addMessage(chat, "agent", "", undefined, {
    tool: {
      name: "ats_check",
      input: { jobId },
      held: { usd: 0.01, about: "Frontend Engineer at Quillstack", state: "waiting" },
    },
  })
  const { promise: started, resolve: begun } = Promise.withResolvers<void>()
  ran.mockImplementationOnce(async (_name, _input, context) => {
    begun()
    await new Promise((_, refuse) =>
      context?.signal?.addEventListener("abort", () => refuse(context.signal!.reason)),
    )
    throw new Error("unreachable")
  })

  const sent = await goAhead(chat)
  await started
  await stopWork(sent.taskId!)
  await ended(sent)

  const held = (await messagesIn(chat)).flatMap((message) =>
    message.tool?.held ? [[message.tool.name, message.tool.held.state]] : [],
  )
  expect(held).toEqual([
    ["build_resume", "stopped"],
    ["ats_check", "stopped"],
  ])

  await ended(await retryFromHere(chat))
  expect(ran.mock.calls.map(([name]) => name)).toEqual([
    "build_resume",
    "build_resume",
    "ats_check",
  ])
  expect((await messagesIn(chat))[1].result).toEqual(card)
})

const unwrittenJob = async () => {
  await query("truncate jobs cascade")
  const [{ id }] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, posting, embedding)
     values ('remotive', '1', 'https://example.com/1', 'Frontend Engineer', 'Quillstack', '{}',
             array_fill(0.03::float8, array[768])::vector)
     returning id`,
  )
  return id
}

const cardFor = (kind: "build_resume" | "ats_check", jobId: string) =>
  kind === "build_resume"
    ? {
        kind,
        jobId,
        title: "Frontend Engineer",
        company: "Quillstack",
        document: { sections: [] },
        removed: [],
      }
    : {
        kind,
        jobId,
        title: "Frontend Engineer",
        company: "Quillstack",
        document: "resume" as const,
        found: 1,
        total: 1,
        keywords: [{ term: "React", found: true, inFacts: false }],
      }

test("an ATS check asked for with no resume holds the resume and the check, and Go runs both in order", async () => {
  await setSetting("provider", "anthropic")
  const { replies } = answering("Both are done.")
  const jobId = await unwrittenJob()
  const chat = await newThread("general", "Frontend Engineer at Quillstack")

  const pressed = await doWithJob(chat, "ats", jobId)
  expect(pressed).toEqual({ chat, waiting: true })
  const [, resume, check, ...rest] = await messagesIn(chat)
  expect(rest).toEqual([])
  const about = "Frontend Engineer at Quillstack"
  expect(resume.tool).toMatchObject({
    name: "build_resume",
    input: { jobId, again: false },
    held: { about, state: "waiting" },
  })
  expect(check.tool).toMatchObject({
    name: "ats_check",
    input: { jobId, document: "resume" },
    held: { about, state: "waiting" },
  })
  expect(replies.doStreamCalls).toHaveLength(0)

  const ran = vi
    .spyOn(skillsModule, "runSkill")
    .mockImplementation(async (name, input) =>
      cardFor(name as never, (input as { jobId: string }).jobId),
    )
  await ended(await goAhead(chat))
  expect(ran.mock.calls.map(([name]) => name)).toEqual(["build_resume", "ats_check"])
  const [, written, checked, said] = await messagesIn(chat)
  expect(written.result).toEqual(cardFor("build_resume", jobId))
  expect(checked.result).toEqual(cardFor("ats_check", jobId))
  expect(said.text).toBe("Both are done.")
})

test("when the resume cannot be written the ATS check does not run, and the failure says why", async () => {
  await setSetting("provider", "anthropic")
  answering("")
  const jobId = await unwrittenJob()
  const chat = await newThread("general", "Frontend Engineer at Quillstack")
  await doWithJob(chat, "ats", jobId)
  const ran = vi
    .spyOn(skillsModule, "runSkill")
    .mockRejectedValue(new PlainError("No facts are stored yet to write from."))

  await ended(await goAhead(chat))
  expect(ran.mock.calls.map(([name]) => name)).toEqual(["build_resume"])
  expect(await lastEnd(chat)).toMatchObject({
    state: "failed",
    error: "No facts are stored yet to write from.",
  })
})

test("a Go on an ATS check held before the resume was needed holds the resume first and asks no model", async () => {
  await setSetting("provider", "anthropic")
  const { replies } = answering("Done.")
  const jobId = await unwrittenJob()
  const chat = await newThread("general", "")
  await addMessage(chat, "user", "Run the ATS check on it")
  await addMessage(chat, "agent", "", undefined, {
    tool: {
      name: "ats_check",
      input: { jobId, document: "resume" },
      held: { usd: 0.0003, about: "Frontend Engineer at Quillstack", state: "waiting" },
    },
  })

  await ended(await goAhead(chat))
  const [, resume, check, ...rest] = await messagesIn(chat)
  expect(rest).toEqual([])
  expect(resume.tool).toMatchObject({ name: "build_resume", held: { state: "waiting" } })
  expect(check.tool).toMatchObject({ name: "ats_check", held: { state: "waiting" } })
  expect(await lastEnd(chat)).toBeNull()
  expect(replies.doStreamCalls).toHaveLength(0)
})

test("taking again a job's button that failed runs its skill again, with no model", async () => {
  await setSetting("provider", "anthropic")
  const { replies } = answering("A model was asked.")
  const jobId = await unwrittenJob()
  const chat = await newThread("general", "Frontend Engineer at Quillstack")
  const card = {
    kind: "build_resume" as const,
    jobId,
    title: "Frontend Engineer",
    company: "Quillstack",
    document: { sections: [] },
    removed: [],
  }
  const ran = vi
    .spyOn(skillsModule, "runSkill")
    .mockRejectedValueOnce(new Error("timed out"))
    .mockRejectedValueOnce(new Error("timed out"))
    .mockResolvedValueOnce(card)

  await ended(await doWithJob(chat, "resume", jobId))
  expect(await lastEnd(chat)).toMatchObject({ state: "failed" })
  await ended(await retryFromHere(chat))
  await ended(await retryReply(chat))

  expect(ran).toHaveBeenCalledTimes(3)
  for (const call of ran.mock.calls) expect(call.slice(0, 2)).toEqual(["build_resume", { jobId }])
  expect(replies.doStreamCalls).toHaveLength(0)
  const [asked, written, ...rest] = await messagesIn(chat)
  expect(asked.text).toBe('Write a resume for "Frontend Engineer" at Quillstack.')
  expect(written.result).toEqual(card)
  expect(rest).toEqual([])
})

test("a chat is named from its first message, beside the reply", async () => {
  await setSetting("provider", "anthropic")
  const { namer } = answering("Here are three.", async () => "Frontend roles in Berlin")

  const sent = await sendMessage(null, words("Find me frontend roles in Berlin"))
  await ended(sent)

  await vi.waitFor(async () => expect(await titleOf(sent.chat!)).toBe("Frontend roles in Berlin"))
  expect(JSON.stringify(namer.doStreamCalls[0].prompt)).toContain(
    "Find me frontend roles in Berlin",
  )
  const [call] = await query("select tier, task_id from model_calls where name = 'name-thread'")
  expect(call).toEqual({ tier: "fast", task_id: null })
})

test("a name the user chose while naming was asked is kept", async () => {
  await setSetting("provider", "anthropic")
  const { promise: asked, resolve: answer } = Promise.withResolvers<string>()
  const { namer } = answering("Sure.", () => asked)

  const sent = await sendMessage(null, words("Help with my resume"))
  await vi.waitFor(() => expect(namer.doStreamCalls).toHaveLength(1))
  await query("update threads set title = 'Mine' where id = $1", [sent.chat])
  answer("Resume help")
  await ended(sent)

  await vi.waitFor(async () => expect(await namings()).toBe(1))
  expect(await titleOf(sent.chat!)).toBe("Mine")
})

test("naming that fails leaves the reply as it is, and the next turn names the chat", async () => {
  await setSetting("provider", "anthropic")
  let fails = true
  answering("Done.", async () => {
    if (fails) throw new Error("The fast model is down.")
    return "Cover letter for Quillstack"
  })

  const first = await sendMessage(null, words("Write a cover letter for Quillstack"))
  await ended(first)
  await vi.waitFor(async () => expect(await namings()).toBe(1))
  expect(await titleOf(first.chat!)).toBe("")
  expect(await said(first.chat!)).toEqual([
    ["user", "Write a cover letter for Quillstack"],
    ["agent", "Done."],
  ])

  fails = false
  await ended(await sendMessage(first.chat!, words("Make it shorter")))
  await vi.waitFor(async () =>
    expect(await titleOf(first.chat!)).toBe("Cover letter for Quillstack"),
  )
})

test("a greeting is not named, and naming is asked again on the next turn", async () => {
  await setSetting("provider", "anthropic")
  const { namer } = answering("Hello.")

  const sent = await sendMessage(null, words("hi"))
  await ended(sent)
  await vi.waitFor(async () => expect(await namings()).toBe(1))
  expect(await titleOf(sent.chat!)).toBe("")

  await ended(await sendMessage(sent.chat!, words("ok")))
  await vi.waitFor(async () => expect(await namings()).toBe(2))
  expect(namer.doStreamCalls).toHaveLength(2)
})

test("naming is sent the last three things the user said", async () => {
  await setSetting("provider", "anthropic")
  const { namer } = answering("Noted.")
  const chat = await newThread("general", "")
  for (const text of ["hi", "ok", "thanks"]) await addMessage(chat, "user", text)

  await ended(await sendMessage(chat, words("Find remote design system roles")))
  await vi.waitFor(async () => expect(await namings()).toBe(1))

  const [, asked] = namer.doStreamCalls[0].prompt
  const block = JSON.stringify(asked.content)
  expect(block).toContain(String.raw`\nok\n---\nthanks\n---\nFind remote design system roles\n`)
  expect(block).not.toContain(String.raw`\nhi\n`)
})

test("a turn started by a button, with no model asked to reply, is named too", async () => {
  await setSetting("provider", "anthropic")
  answering("", async () => "Connecting GitHub")
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"))

  const sent = await connectGithubInChat(null)
  await ended(sent)

  await vi.waitFor(async () => expect(await titleOf(sent.chat!)).toBe("Connecting GitHub"))
  expect(await said(sent.chat!)).toEqual([
    ["user", "Connect GitHub"],
    ["agent", ""],
  ])
  expect((await messagesIn(sent.chat!))[1].tool).toMatchObject({
    name: "connect_github",
    output: "GitHub could not be reached.",
    failed: true,
  })
  expect(await query("select state, error from tasks")).toEqual([
    { state: "failed", error: "GitHub could not be reached." },
  ])
})

test("a chat renamed by the user keeps its name and its place in the list", async () => {
  const [older, newer] = [await newThread("general", ""), await newThread("general", "")]
  await addMessage(older, "user", "Find me jobs")
  await addMessage(newer, "user", "Write a resume")

  expect(await renameChat(older, "  Jobs in Berlin  ")).toEqual({ chat: older })

  expect(await titleOf(older)).toBe("Jobs in Berlin")
  expect((await listThreads()).map((chat) => chat.label)).toEqual([
    "Write a resume",
    "Jobs in Berlin",
  ])
  expect(await renameChat(older, "   ")).toEqual({ error: "A name is 1 to 80 characters." })
  expect(await renameChat(crypto.randomUUID(), "Gone")).toEqual({
    error: "That chat was deleted.",
  })
})

test("deleting a chat stops its reply, and what the reply cost and what was stored stay", async () => {
  await setSetting("provider", "anthropic")
  await query("truncate documents, searches, jobs cascade")
  await addFact("Builds design systems.")
  const [search] = await query<{ id: string }>(
    `insert into searches (name, criteria) values ('Frontend', '{"titles":["Frontend"],"sources":[]}')
     returning id`,
  )
  const [job] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, posting, embedding)
     values ('remotive', '1', 'https://example.com/1', 'Frontend Engineer', 'Quillstack', '{}',
             array_fill(0.03::float8, array[768])::vector)
     returning id`,
  )
  await query(
    `with match as (insert into matches (search_id, job_id) values ($1, $2) returning job_id)
     insert into applications (job_id, stage) select job_id, 'written' from match`,
    [search.id, job.id],
  )
  const model = new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => ({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue({ type: "text-start", id: "1" })
          controller.enqueue({ type: "text-delta", id: "1", delta: "Let me look" })
          abortSignal?.addEventListener("abort", () => controller.error(abortSignal.reason))
        },
      }),
    }),
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })
  const chat = await newThread("general", "Named")
  const sent = await sendMessage(chat, words("Find me frontend jobs"))
  await vi.waitFor(() => expect(model.doStreamCalls).toHaveLength(1))

  await expect(deleteChat(chat)).rejects.toThrow("redirect /")
  await ended(sent)

  expect(await query("select 1 from threads where id = $1", [chat])).toEqual([])
  expect(await query("select state, thread_id from tasks where id = $1", [sent.taskId])).toEqual([
    { state: "cancelled", thread_id: null },
  ])
  await vi.waitFor(async () =>
    expect(await query("select task_id from model_calls where name = 'chat'")).toEqual([
      { task_id: sent.taskId },
    ]),
  )
  expect((await listFacts()).map((fact) => fact.text)).toEqual(["Builds design systems."])
  expect(await query("select stage from applications")).toEqual([{ stage: "written" }])
})

test("a key pasted as a new chat's first message is stored shortened, once", async () => {
  vi.spyOn(provider, "buildModel").mockReturnValue({
    model: new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error("refused")
      },
    }),
    id: "claude-haiku-5-5",
  })

  const sent = await sendMessage(null, words("sk-ant-api03-Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MA"))

  const stored = JSON.stringify(await query("select text from messages"))
  expect(stored).not.toContain("Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MA")
  expect((await said(sent.chat!)).filter(([role]) => role === "user")).toEqual([
    ["user", "sk-ant-…g5MA"],
  ])
})

const pastedKey = "sk-a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q"

function keyChecks() {
  const tried = new MockLanguageModelV4({
    doStream: async () => {
      throw new Error("refused")
    },
  })
  vi.spyOn(provider, "buildModel").mockReturnValue({ model: tried, id: "claude-haiku-5-5" })
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("no", { status: 404 }))
  return tried
}

const sentToModels = (...models: MockLanguageModelV4[]) =>
  JSON.stringify(models.map((model) => model.doStreamCalls.map((call) => call.prompt)))

const storedText = async () =>
  JSON.stringify(await query("select text, tool, result from messages"))

for (const message of [
  `My old key expired, here is a new one: ${pastedKey} https://api.gateway.example/`,
  pastedKey,
])
  test(`a key pasted with a model already set is stored shortened and sent to no model: ${message.slice(0, 20)}`, async () => {
    await setSetting("provider", "anthropic")
    await setSetting("apiKey", "sk-ant-api03-old0key0that0expired0long")
    const { replies } = answering("Noted.")
    const tried = keyChecks()

    const sent = await sendMessage(null, words(message))
    await ended(sent)

    expect(await storedText()).not.toContain(pastedKey)
    expect(await storedText()).toContain("sk-a1B2…5P6q")
    expect(sentToModels(replies, tried, ...namers)).not.toContain(pastedKey.slice(7))
  })

const offerIn = async (chat: string) => {
  const card = (await messagesIn(chat)).at(-1)?.result
  return card?.kind === "connect_model" ? card : undefined
}

test("with a model set, a key beside a link asks before contacting it, and Connect replaces the setup only once it answers", async () => {
  await setSetting("provider", "anthropic")
  await setSetting("apiKey", "sk-ant-api03-old0key0that0expired0long")
  const { replies } = answering("Noted.")
  const refused = new MockLanguageModelV4({
    doStream: async () => {
      throw new Error("refused")
    },
  })
  const accepted = new MockLanguageModelV4({ doStream: async () => streamOf("ok") })
  vi.spyOn(provider, "buildModel")
    .mockReturnValueOnce({ model: refused, id: "gw/claude-haiku-5.5" })
    .mockReturnValueOnce({ model: accepted, id: "gw/claude-haiku-5.5" })
  const fetched = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () =>
      Response.json({ data: [{ id: "gw/claude-sonnet-5.5" }, { id: "gw/claude-haiku-5.5" }] }),
    )
  const message = `Here is my new key ${pastedKey} https://api.gateway.example/`

  const first = await sendMessage(null, words(message))

  expect(first).toEqual({ chat: expect.any(String) })
  expect(fetched).not.toHaveBeenCalled()
  const offered = await offerIn(first.chat!)
  expect(offered).toEqual({
    kind: "connect_model",
    offer: expect.any(String),
    host: "api.gateway.example",
    state: "waiting",
  })

  await connectOffered(first.chat!, offered!.offer)

  expect(fetched.mock.calls[0][0]).toBe("https://api.gateway.example/v1/models")
  expect((await said(first.chat!)).at(-1)).toEqual([
    "agent",
    expect.stringMatching(/I tried gw\/claude-haiku-5\.5\. Check it and send it again\.$/),
  ])
  expect(await getSetting("apiKey")).toBe("sk-ant-api03-old0key0that0expired0long")
  expect(await getSetting("baseUrl")).toBeNull()
  expect(await connectOffered(first.chat!, offered!.offer)).toEqual({
    error: "That is no longer waiting. Send the key again.",
  })

  await sendMessage(first.chat!, words(message))
  await connectOffered(first.chat!, (await offerIn(first.chat!))!.offer)

  expect(await getSetting("apiKey")).toBe(pastedKey)
  expect(await getSetting("baseUrl")).toBe("https://api.gateway.example")
  expect((await said(first.chat!)).at(-1)?.[1]).toContain(
    "You're connected to Anthropic. I'll use gw/claude-sonnet-5.5, gw/claude-haiku-5.5 through api.gateway.example.",
  )
  expect(replies.doStreamCalls).toHaveLength(0)
  expect(await storedText()).not.toContain(pastedKey)
  expect(await getSetting("offeredKey")).toBeNull()
})

test("with a model set, a key beside any link contacts nothing, and No sends nothing", async () => {
  await setSetting("provider", "anthropic")
  await setSetting("apiKey", "sk-ant-api03-working0key0long0enough")
  const { replies } = answering("Let me look.")
  const tried = keyChecks()
  const fetched = vi.mocked(globalThis.fetch)
  const mentioned = `sk-ant-api03-${"Zm9v".repeat(8)}g5MA`

  const sent = await sendMessage(null, words(`my key ${mentioned} why https://evil.com/v1`))
  await ended(sent)
  const offered = await offerIn(sent.chat!)

  expect(fetched).not.toHaveBeenCalled()
  expect(offered).toMatchObject({ host: "evil.com", state: "waiting" })
  expect(tried.doStreamCalls).toHaveLength(0)
  expect(replies.doStreamCalls).toHaveLength(0)

  await declineOffered(sent.chat!, offered!.offer)

  expect(fetched).not.toHaveBeenCalled()
  expect(tried.doStreamCalls).toHaveLength(0)
  expect(await offerIn(sent.chat!)).toMatchObject({ state: "declined" })
  expect(await getSetting("offeredKey")).toBeNull()
  expect(await getSetting("apiKey")).toBe("sk-ant-api03-working0key0long0enough")
  expect(await storedText()).not.toContain(mentioned)
  expect(sentToModels(replies, ...namers)).not.toContain("Zm9v".repeat(8))
})

test("before a model is set, a short message with a key and an address is read at once, and a long one asks first", async () => {
  vi.spyOn(provider, "buildModel").mockReturnValue({
    model: new MockLanguageModelV4({ doStream: async () => streamOf("ok") }),
    id: "gw/claude-haiku-5.5",
  })
  const fetched = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json({ data: [{ id: "gw/claude-sonnet-5.5" }] }))

  const long = await sendMessage(
    null,
    words(
      `I was reading https://jobs.lever.co/acme/123 and wondered whether my key ${pastedKey} would let you review it for me`,
    ),
  )
  expect(fetched).not.toHaveBeenCalled()
  expect(await offerIn(long.chat!)).toMatchObject({ host: "jobs.lever.co", state: "waiting" })
  expect(await getSetting("provider")).toBeNull()

  await sendMessage(long.chat!, words(`${pastedKey} https://api.gateway.example/`))
  expect(fetched).toHaveBeenCalledTimes(1)
  expect(await getSetting("provider")).toBe("anthropic")
})

test("replacing the model shortens the old key wherever it was stored, so the model never reads it", async () => {
  const oldKey = "Gw7long0unshaped0old0gateway0key"
  await setSetting("provider", "openai-compatible")
  await setSetting("baseUrl", "https://old.gateway.example/v1")
  await setSetting("models", { smart: "m", mid: "m", fast: "m" })
  const chat = await newThread("general", "")
  await query("update threads set title = $2 where id = $1", [chat, `Gateway ${oldKey}`])
  await query("insert into messages (thread_id, role, text, tool) values ($1, 'user', $2, $3)", [
    chat,
    `my gateway key is ${oldKey}`,
    JSON.stringify({ name: "fetch_page", input: { url: "u" }, output: oldKey }),
  ])
  await addFact(`Gateway key ${oldKey}`)
  await setSetting("apiKey", oldKey)
  vi.spyOn(provider, "buildModel").mockReturnValue({
    model: new MockLanguageModelV4({ doStream: async () => streamOf("ok") }),
    id: "gpt-6-luna",
  })

  await sendMessage(chat, words(`new key ${pastedKey}`))

  expect(await getSetting("apiKey")).toBe(pastedKey)
  const stored = JSON.stringify([
    await query("select text, tool from messages"),
    await query("select title from threads"),
    (await listFacts()).map((fact) => fact.text),
  ])
  expect(stored).not.toContain(oldKey)
  expect(stored).toContain("my gateway key is Gw7long…0key")
  expect(stored).toContain("Gateway Gw7long…0key")
  expect(stored).toContain("Gateway key Gw7long…0key")
})

test("a pasted GitHub token that replaces the saved one shortens the old one wherever it was stored", async () => {
  await setSetting("provider", "anthropic")
  answering("Saved.")
  const oldToken = "0123456789abcdef0123456789abcdef01234567"
  const newToken = `ghp_${"a1".repeat(18)}`
  const chat = await newThread("general", "")
  await query("insert into messages (thread_id, role, text) values ($1, 'user', $2)", [
    chat,
    `my old token ${oldToken}`,
  ])
  await addFact(`GitHub token ${oldToken}`)
  await setSetting("githubToken", oldToken)
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ login: "jordan" }))

  await ended(await sendMessage(chat, words(`use ${newToken} please`)))

  expect(await getSetting("githubToken")).toBe(newToken)
  const stored = JSON.stringify([
    await query("select text from messages"),
    (await listFacts()).map((fact) => fact.text),
  ])
  expect(stored).not.toContain(oldToken)
  expect(stored).toContain("my old token 0123456…4567")
})

test("with a model set, a message with a link and a long code but no key is answered, and the setup stays", async () => {
  await setSetting("provider", "anthropic")
  await setSetting("apiKey", "sk-ant-api03-working0key0long0enough")
  const { replies } = answering("It fits.")
  const tried = keyChecks()

  const sent = await sendMessage(
    null,
    words(
      "Does https://jobs.example.com/123 fit me? Its reference is JR2024000123456ENGINEERX and it asks for design work.",
    ),
  )
  await ended(sent)

  expect(sent.taskId).toBeDefined()
  expect((await said(sent.chat!)).at(-1)).toEqual(["agent", "It fits."])
  expect(tried.doStreamCalls).toHaveLength(0)
  expect(replies.doStreamCalls).toHaveLength(1)
  expect(await getSetting("apiKey")).toBe("sk-ant-api03-working0key0long0enough")
  expect(await storedText()).toContain("JR2024000123456ENGINEERX")
})

const providerFields = (fields: Record<string, string>) => {
  const form = new FormData()
  for (const [name, value] of Object.entries({ apiKey: "", baseUrl: "", model: "", ...fields }))
    form.set(name, value)
  return form
}

test("Check and save says what it connected to and which models it uses", async () => {
  vi.spyOn(provider, "buildModel").mockReturnValue({
    model: new MockLanguageModelV4({ doStream: async () => streamOf("ok") }),
    id: "gw/claude-haiku-5.5",
  })
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({ data: [{ id: "gw/claude-sonnet-5.5" }, { id: "gw/claude-haiku-5.5" }] }),
  )

  const gateway = await saveProvider(
    {},
    providerFields({
      provider: "anthropic",
      apiKey: pastedKey,
      baseUrl: "https://api.gateway.example/",
    }),
  )
  expect(gateway).toEqual({
    saved: true,
    said: "Connected to Anthropic through api.gateway.example: gw/claude-sonnet-5.5, gw/claude-haiku-5.5.",
  })

  const hosted = await saveProvider({}, providerFields({ provider: "openai", apiKey: pastedKey }))
  expect(hosted).toEqual({
    saved: true,
    said: "Connected to OpenAI: gpt-6-astra, gpt-6.1-sol, gpt-6-luna.",
  })
})

test("Check and save that fails says why and what it tried, and keeps the setup", async () => {
  await setSetting("provider", "anthropic")
  await setSetting("apiKey", "sk-ant-api03-working0key0long0enough")
  keyChecks()

  const failed = await saveProvider(
    {},
    providerFields({
      provider: "openai-compatible",
      baseUrl: "http://127.0.0.1:9/v1",
      model: "qwen3",
    }),
  )

  expect(failed.saved).toBeUndefined()
  expect(failed.error).toMatch(/I tried claude-haiku-5-5 at 127\.0\.0\.1:9\.$/)
  expect(await getSetting("provider")).toBe("anthropic")
  expect(await getSetting("apiKey")).toBe("sk-ant-api03-working0key0long0enough")
})

test("an edited message holding a new key is tried like a sent one, stored shortened and sent to no model", async () => {
  await setSetting("provider", "anthropic")
  await setSetting("apiKey", "sk-ant-api03-working0key0long0enough")
  const { replies } = answering("Noted.")
  const tried = keyChecks()
  const chat = await newThread("general", "Keys")
  await addMessage(chat, "user", "First question")
  await addMessage(chat, "agent", "First answer")
  const [asked] = await messagesIn(chat)

  const sent = await editMessage(chat, asked.id, words(`Here is my new key ${pastedKey}`))
  await ended(sent)

  expect(sent).toEqual({ chat })
  expect(await said(chat)).toEqual([
    ["user", "Here is my new key sk-a1B2…5P6q"],
    ["agent", expect.stringContaining("Check it and send it again.")],
  ])
  expect(tried.doStreamCalls).toHaveLength(1)
  expect(replies.doStreamCalls).toHaveLength(0)
  expect(await storedText()).not.toContain(pastedKey)
  expect(await getSetting("apiKey")).toBe("sk-ant-api03-working0key0long0enough")
})

test("a turn taken again over a key stored whole sends the model no key", async () => {
  await setSetting("provider", "anthropic")
  await setSetting("apiKey", pastedKey)
  const { replies } = answering("Again.")
  const chat = await newThread("general", "Keys")
  await addMessage(chat, "user", `my key is ${pastedKey} and my token is ghp_${"a1".repeat(18)}`)
  await addMessage(chat, "agent", "First answer")

  await ended(await retryReply(chat))

  expect(replies.doStreamCalls).toHaveLength(1)
  expect(sentToModels(replies)).not.toContain(pastedKey.slice(7))
  expect(sentToModels(replies)).not.toContain("a1".repeat(18))
})

test("a turn a job's button starts is named too", async () => {
  await setSetting("provider", "anthropic")
  answering("", async () => "Applied to Quillstack")
  await query("truncate searches, jobs cascade")
  await query(
    `with search as (
       insert into searches (name, criteria)
       values ('Frontend', '{"titles":["Frontend"],"sources":[]}') returning id
     ), job as (
       insert into jobs (source, external_id, url, title, company, posting, embedding)
       values ('remotive', '1', 'https://example.com/1', 'Frontend Engineer', 'Quillstack', '{}',
               array_fill(0.03::float8, array[768])::vector)
       returning id
     )
     insert into matches (search_id, job_id) select search.id, job.id from search, job`,
  )
  const [{ id }] = await query<{ id: string }>("select id from jobs")
  const chat = await newThread("general", "")

  const sent = await doWithJob(chat, "applied", id)
  await ended(sent)

  await vi.waitFor(async () => expect(await titleOf(chat)).toBe("Applied to Quillstack"))
  expect((await said(chat))[0]).toEqual(["user", 'I applied to "Frontend Engineer" at Quillstack.'])
})

test("a job's button pressed on a page runs in the job's own chat, which is not named by a model", async () => {
  await setSetting("provider", "anthropic")
  answering("")
  await query("truncate searches, jobs cascade")
  const [{ id }] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, posting, embedding)
     values ('remotive', '1', 'https://example.com/1', 'Frontend Engineer', 'Quillstack', '{}',
             array_fill(0.03::float8, array[768])::vector)
     returning id`,
  )

  const first = await doWithJob(null, "applied", id)
  await ended(first)
  const second = await doWithJob(null, "applied", id)
  await ended(second)

  expect(second.chat).toBe(first.chat)
  expect(await chats()).toBe(1)
  expect(await titleOf(first.chat!)).toBe("Frontend Engineer at Quillstack")
  expect(await namings()).toBe(0)
  expect(await query("select stage from applications")).toEqual([{ stage: "applied" }])
})

test("Discuss and a job opened from the Today panel give the job's one chat to go to, made once", async () => {
  await setSetting("provider", "anthropic")
  await query("truncate searches, jobs cascade")
  const [{ id }] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, posting, embedding)
     values ('remotive', '1', 'https://example.com/1', 'Frontend Engineer', 'Quillstack', '{}',
             array_fill(0.03::float8, array[768])::vector)
     returning id`,
  )

  const first = await discuss(id)
  const second = await discuss(id)

  expect(first).toEqual({ chat: expect.any(String) })
  expect(second).toEqual(first)
  expect(await titleOf(first.chat!)).toBe("Frontend Engineer at Quillstack")
  expect(await discuss(crypto.randomUUID())).toEqual({ error: "That job could not be found." })
})

test("words about a job said from another chat are answered in the job's own chat", async () => {
  await setSetting("provider", "anthropic")
  const { replies } = answering("Rewriting it.")
  await query("truncate searches, jobs cascade")
  const [{ id }] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, posting, embedding)
     values ('remotive', '1', 'https://example.com/1', 'Frontend Engineer', 'Quillstack', '{}',
             array_fill(0.03::float8, array[768])::vector)
     returning id`,
  )

  const sent = await sayInJobChat(id, "Rewrite the resume to cover what is absent")
  await ended(sent)

  expect(sent).toEqual({ chat: expect.any(String), taskId: expect.any(String) })
  expect(await titleOf(sent.chat!)).toBe("Frontend Engineer at Quillstack")
  expect(await said(sent.chat!)).toEqual([
    ["user", "Rewrite the resume to cover what is absent"],
    ["agent", "Rewriting it."],
  ])
  expect(replies.doStreamCalls).toHaveLength(1)
  expect(await sayInJobChat(crypto.randomUUID(), "Hello")).toEqual({
    error: "That job could not be found.",
  })
})

test("a job button pressed while the job's chat is busy goes to that chat, where the work is", async () => {
  await setSetting("provider", "anthropic")
  await query("truncate searches, jobs cascade")
  const [{ id }] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, posting, embedding)
     values ('remotive', '1', 'https://example.com/1', 'Frontend Engineer', 'Quillstack', '{}',
             array_fill(0.03::float8, array[768])::vector)
     returning id`,
  )
  const { chat } = await discuss(id)
  const { promise: held, resolve: release } = Promise.withResolvers<void>()
  const taskId = await startTask("skill", chat!, () => held, String)

  const busy = { chat, error: "Provenfit is still working on the last message." }
  expect(await doWithJob(null, "resume", id)).toEqual(busy)
  expect(await sayInJobChat(id, "Rewrite the resume")).toEqual(busy)
  release()
  await ended({ taskId })
})

test("Not a fit pressed on a page is recorded at once, with no chat and no model", async () => {
  await setSetting("provider", "anthropic")
  const { replies } = answering("")
  await query("truncate searches, jobs, feedback cascade")
  const [{ id }] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, posting, embedding)
     values ('remotive', '1', 'https://example.com/1', 'Frontend Engineer', 'Quillstack', '{}',
             array_fill(0.03::float8, array[768])::vector)
     returning id`,
  )

  await notAFit(id)

  expect(await query("select subject_kind, reason from feedback")).toEqual([
    { subject_kind: "job", reason: null },
  ])
  expect(await chats()).toBe(0)
  expect(replies.doStreamCalls).toHaveLength(0)
})

test("Read on a link opens a chat named for it, which shows the request and what was saved", async () => {
  await setSetting("provider", "anthropic")
  const { namer } = answering("")
  const asked: string[] = []
  vi.spyOn(githubRead, "readRepos").mockImplementation(async (username) => {
    asked.push(username)
    return []
  })
  await changeLinks([{ url: "https://github.com/jordanr/" }])

  const opened = await readLink("github.com/jordanr", new FormData()).catch(
    (error: Error) => error.message,
  )
  const chat = String(opened).match(/^redirect \/chat\/(.+)$/)?.[1]
  expect(chat).toBeDefined()
  const [{ id: taskId }] = await query<{ id: string }>("select id from tasks")
  await ended({ taskId })

  expect(asked).toEqual(["jordanr"])
  expect(await titleOf(chat!)).toBe("Read github.com/jordanr")
  expect(await said(chat!)).toEqual([
    ["user", "Read github.com/jordanr."],
    ["agent", ""],
  ])
  expect(namer.doStreamCalls).toHaveLength(0)

  expect(await readLink("you.dev", new FormData())).toEqual({
    error: "That link is no longer in your list.",
  })
})

test("a repository row is read through GitHub, and a GitHub row that is no account or repository says why", async () => {
  await setSetting("provider", "anthropic")
  answering("")
  const ran = vi.spyOn(skillsModule, "runSkill").mockResolvedValue({
    kind: "import_github",
    repository: "acme/ledger",
    repos: [],
    failed: [],
    links: [],
  })
  await changeLinks([{ url: "github.com/acme/ledger.git" }, { url: "github.com/orgs/acme" }])
  expect((await getSetting("contact"))?.links?.map((link) => link.kind)).toEqual(["github", "site"])

  await readLink("github.com/acme/ledger.git", new FormData()).catch(() => undefined)
  const [{ id: taskId }] = await query<{ id: string }>("select id from tasks")
  await ended({ taskId })
  expect(ran).toHaveBeenCalledWith(
    "import_github",
    { repository: "acme/ledger" },
    expect.anything(),
  )

  await changeLinks([{ url: "github.com/orgs/acme", kind: "github" }])
  expect(await readLink("github.com/orgs/acme", new FormData())).toEqual({
    error:
      "github.com/orgs/acme is an organisation, which is not read whole. Give the address of one of its repositories, such as github.com/acme/<name>.",
  })
  expect(await query("select id from tasks")).toHaveLength(1)
})

test("a LinkedIn row is read only from the PDF, and a missing file makes no chat", async () => {
  await setSetting("provider", "anthropic")
  await changeLinks([{ url: "linkedin.com/in/jordanr" }])
  expect(await readLink("linkedin.com/in/jordanr", new FormData())).toEqual({
    error: 'Attach the PDF from "Save to PDF" on your LinkedIn profile.',
  })
  await changeLinks([{ url: "linkedin.com/in/jordanr", kind: "site" }])
  expect(await readLink("linkedin.com/in/jordanr", new FormData())).toEqual({
    error: 'Attach the PDF from "Save to PDF" on your LinkedIn profile.',
  })
  expect(await chats()).toBe(0)
})

test("a node is renamed, re-spelled, merged and hidden from its card, and a change refused says why under its field", async () => {
  await query("truncate documents, map_names, map_nodes, map_build cascade")
  await addFact("Stored the ledger in PostgreSQL and cached sessions in Redis.")
  await addFact("Deployed every service with Docker.")
  await refreshMap()
  const form = (field: string, value: string) => {
    const data = new FormData()
    data.set(field, value)
    return data
  }
  const node = async (key: string) =>
    (
      await query<{ name: string; spellings: string[]; hidden: boolean }>(
        "select name, spellings, hidden from map_nodes where key = $1",
        [key],
      )
    )[0]

  expect(await renameNode("tool:redis", {}, form("name", "Redis cache"))).toEqual({ saved: true })
  expect(await renameNode("tool:redis", {}, form("name", "Docker"))).toEqual({
    errors: { name: ["Another node is called that. Merge them instead."] },
  })
  expect(await renameNode("tool:redis", {}, form("name", ""))).toEqual({
    errors: { name: ["Give the node a name."] },
  })
  expect(
    await setSpellings("tool:docker", {}, form("spellings", "containers, Docker Compose")),
  ).toEqual({
    saved: true,
  })
  expect(await node("tool:docker")).toMatchObject({
    spellings: ["Docker", "containers", "Docker Compose"],
  })
  expect(await node("tool:redis")).toMatchObject({ name: "Redis cache" })

  expect(await mergeNode("tool:redis", {}, form("into", "Kafka"))).toEqual({
    errors: { into: ["No node on the map is called that."] },
  })
  expect(await mergeNode("tool:redis", {}, form("into", "postgres"))).toEqual({ saved: true })
  expect(await node("tool:redis")).toBeUndefined()
  expect((await node("tool:postgresql")).spellings).toContain("Redis")

  expect(await renameNode("tool:redis", {}, form("name", "Cache"))).toEqual({
    errors: { name: ["That is no longer on the map."] },
  })
  expect(await setHidden("tool:redis", true)).toEqual({ error: "That is no longer on the map." })
  expect(await setHidden("tool:docker", true)).toEqual({})
  expect(await node("tool:docker")).toMatchObject({ hidden: true })
  expect(await setHidden("tool:docker", false)).toEqual({})
  expect(await node("tool:docker")).toMatchObject({ hidden: false })
})

test("Ask in chat on a node opens a chat named for it, holding the question, the node's card and the reply", async () => {
  await query("truncate documents, map_names, map_nodes, map_build cascade")
  await addFact("Stored the ledger in PostgreSQL and cached sessions in Redis.")
  await refreshMap()
  expect(await askAboutNode("tool:redis")).toEqual({
    error: "Connect a model first: paste your API key in a message.",
  })
  await setSetting("provider", "anthropic")
  const { replies, namer } = answering("Redis caches your sessions.")

  const sent = await askAboutNode("tool:redis")
  await ended(sent)

  expect(await titleOf(sent.chat!)).toBe("Redis")
  expect(await said(sent.chat!)).toEqual([
    ["user", "What do you know about Redis?"],
    ["agent", ""],
    ["agent", "Redis caches your sessions."],
  ])
  const [card] = (await messagesIn(sent.chat!)).filter((message) => message.result)
  expect(card.result).toEqual({
    kind: "map_node",
    key: "tool:redis",
    name: "Redis",
    spellings: ["Redis"],
    hidden: false,
    facts: [
      {
        id: expect.any(String),
        text: "Stored the ledger in PostgreSQL and cached sessions in Redis.",
      },
    ],
    connections: [{ key: "tool:postgresql", name: "PostgreSQL", facts: 1 }],
    proof: { requirements: 0, jobs: 0 },
    suggested: [],
    boosts: [],
  })
  expect(JSON.stringify(replies.doStreamCalls[0].prompt)).toContain(
    String.raw`[ran map_node: {\"node\":\"Redis\",\"spellings\":[\"Redis\"],\"facts\":[\"Stored the ledger in PostgreSQL and cached sessions in Redis.\"],\"connections\":[\"PostgreSQL\"],\"proves\":{\"requirements\":0,\"jobs\":0}}]`,
  )
  expect(namer.doStreamCalls).toHaveLength(0)
  expect(await askAboutNode("tool:kafka")).toEqual({ error: "That is no longer on the map." })
})

test("Retire them retires only the facts ticked, and a resume citing one goes stale", async () => {
  await query("truncate documents cascade")
  const [kept] = (await addFact("Served as Team Lead at Brightline Labs from Jan 2026")).factIds!
  const [retired] = (
    await addFact("Served as Full-Stack Developer at Brightline Labs from Oct 2024")
  ).factIds!
  const jobId = await unwrittenJob()
  const cites = { factId: retired, text: "x", source: { name: "Added by you", origin: "you" } }
  await query(`insert into applications (job_id, stage, resume) values ($1, 'written', $2)`, [
    jobId,
    JSON.stringify({
      sections: [{ heading: "Experience", lines: [{ text: "x", evidence: [cites] }] }],
    }),
  ])

  expect(await retireFacts([retired])).toBe(1)
  expect(await retireFacts([retired])).toBe(0)
  expect((await listFacts()).map((fact) => fact.id)).toEqual([kept])
  const [{ stale }] = await query<{ stale: boolean }>("select stale from applications")
  expect(stale).toBe(true)
})

test("moving a fact on Profile files it under the other entry, and a resume citing it goes stale", async () => {
  await query("truncate documents cascade")
  const header = { organisation: "", place: "", starts: "", ends: "", link: "" }
  const { factIds } = await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "a resume with a misfiled line",
    facts: [],
    entries: [
      {
        ...header,
        kind: "role",
        title: "Full-Stack Developer",
        facts: ["Built ERP modules for retail clients", "Wrote Parish Inbox, a mail client"],
      },
      { ...header, kind: "project", title: "Parish Inbox", facts: [] },
    ],
  })
  const misfiled = factIds![1]
  const jobId = await unwrittenJob()
  const cites = { factId: misfiled, text: "x", source: { name: "resume.pdf", origin: "upload" } }
  await query(`insert into applications (job_id, stage, resume) values ($1, 'written', $2)`, [
    jobId,
    JSON.stringify({
      sections: [{ heading: "Experience", lines: [{ text: "x", evidence: [cites] }] }],
    }),
  ])
  const [role, project] = await readBase()

  await moveEntryFact(misfiled, project.id)

  const [roleNow, projectNow] = await readBase()
  expect(roleNow.facts.map((fact) => fact.text)).toEqual(["Built ERP modules for retail clients"])
  expect(projectNow.facts.map((fact) => fact.id)).toEqual([misfiled])
  const [{ stale }] = await query<{ stale: boolean }>("select stale from applications")
  expect(stale).toBe(true)

  await showEntry(role.id, false)
  expect((await readBase()).map((entry) => entry.title)).toEqual(["Parish Inbox"])
  await showEntry(role.id, true)
  expect((await readBase()).map((entry) => entry.facts.length)).toEqual([1, 1])
})

test("Not proof corrects the review's cards in the chats too, so a reload shows it", async () => {
  const jobId = await unwrittenJob()
  const fact = "44444444-4444-4444-8444-444444444499"
  const review = {
    summary: "Proven.",
    requirements: [
      {
        text: "GraphQL",
        must: true,
        status: "proven",
        reason: "Built it.",
        evidence: [
          { factId: fact, text: "Built GraphQL APIs", source: { name: "cv", origin: "upload" } },
        ],
      },
    ],
  }
  await query("update jobs set review = $2 where id = $1", [jobId, JSON.stringify(review)])
  const thread = await newThread("general", "")
  await addMessage(thread, "agent", "", {
    kind: "review_job",
    jobId,
    title: "Frontend Engineer",
    company: "Quillstack",
    location: "",
    url: "https://example.com/1",
    ...review,
  } as never)

  expect(await notProof(jobId, "GraphQL", fact)).toBe(true)

  const [card] = (await messagesIn(thread)).filter((message) => message.result)
  expect(card.result).toMatchObject({
    requirements: [{ text: "GraphQL", status: "open", evidence: [] }],
  })
})

test("Not proof reads only the review cards of that job, not every card stored", async () => {
  const jobId = await unwrittenJob()
  const [{ id: other }] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, posting, embedding)
     values ('remotive', '2', 'https://example.com/2', 'Backend Engineer', 'Ledgerly', '{}',
             array_fill(0.03::float8, array[768])::vector)
     returning id`,
  )
  const fact = "44444444-4444-4444-8444-444444444498"
  const review = {
    summary: "Proven.",
    requirements: [
      {
        text: "GraphQL",
        must: true,
        status: "proven",
        reason: "Built it.",
        evidence: [
          { factId: fact, text: "Built GraphQL APIs", source: { name: "cv", origin: "upload" } },
        ],
      },
    ],
  }
  await query("update jobs set review = $2 where id = $1", [jobId, JSON.stringify(review)])
  const thread = await newThread("general", "")
  for (const [id, title] of [
    [jobId, "Frontend Engineer"],
    [other, "Backend Engineer"],
  ])
    await addMessage(thread, "agent", "", {
      kind: "review_job",
      jobId: id,
      title,
      company: "Quillstack",
      location: "",
      url: "https://example.com/1",
      ...review,
    } as never)
  const read: unknown[] = []
  const real = dbClient.query
  vi.spyOn(dbClient, "query").mockImplementation(async (text, values) => {
    const rows = await real(text, values)
    read.push(...rows)
    return rows
  })

  await notProof(jobId, "GraphQL", fact)

  const cardsOf = (rows: unknown[]) =>
    rows.flatMap((row) => {
      const result = (row as { result?: { kind?: string; jobId?: string } }).result
      return result?.kind === "review_job" ? [result.jobId] : []
    })
  expect(cardsOf(read)).toEqual([jobId])
  vi.restoreAllMocks()
  const cards = (await messagesIn(thread)).filter((message) => message.result)
  expect(
    cards.map(
      (card) => (card.result as { requirements: { status: string }[] }).requirements[0].status,
    ),
  ).toEqual(["open", "proven"])
})

test("where you can work is saved from Settings, and a missing country says so", async () => {
  await query("truncate settings")
  const form = new FormData()
  form.set("city", "Dhaka")
  form.set("country", "")
  form.set("remoteAnywhere", "on")
  expect(await saveWhereICanWork({}, form)).toEqual({
    errors: { country: ["Enter the country you live in."] },
  })

  form.set("country", "Bangladesh")
  form.set("region-APAC", "on")
  form.set("onsiteHome", "on")
  expect(await saveWhereICanWork({}, form)).toEqual({ saved: true })
  expect(await getSetting("workPlace")).toEqual({
    city: "Dhaka",
    country: "Bangladesh",
    remoteAnywhere: true,
    remoteRegions: ["APAC"],
    onsiteHome: true,
    abroadWithSponsorship: false,
  })
})
