import { simulateReadableStream } from "ai"
import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"

import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import { addMessage, newThread, messagesIn } from "@/lib/threads"
import { reply } from "@/lib/threads/reply"
import {
  lastEnd,
  runningTask,
  runningThreads,
  startTask,
  stopTask,
  watchTask,
  type TaskEvent,
} from "@/lib/worker/tasks"

// A reply looks up the facts closest to the user's message, which needs no real embedding model here.
vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => [1, ...new Array<number>(767).fill(0)]),
}))

const reason = (error: unknown) => (error instanceof Error ? error.message : "Unknown")

/** Follows a task to its end and returns everything it reported. */
function follow(id: string) {
  const events: TaskEvent[] = []
  const ended = new Promise<TaskEvent[]>((resolve) => {
    void watchTask(id, (event) => {
      events.push(event)
      if (event.type === "end") resolve(events)
    })
  })
  return { events, ended }
}

const taskRow = async (id: string) =>
  (await query("select kind, state, error from tasks where id = $1", [id]))[0]

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate threads, tasks, settings, model_calls cascade")
})

test("a task reports what it writes and does, and a watcher that joins late starts from where it stands", async () => {
  const thread = await newThread("general", "")
  // The clock is set by hand, so the times a task reports can be checked to the second.
  const began = 1_800_000_000_000
  const clock = vi.spyOn(Date, "now").mockReturnValue(began)
  let carryOn = () => {}
  const paused = new Promise<void>((resolve) => (carryOn = resolve))
  const id = await startTask(
    "reply",
    thread,
    async (task) => {
      task.text("Looking")
      clock.mockReturnValue(began + 2000)
      task.step("find_jobs")
      await paused
      task.saved()
      clock.mockReturnValue(began + 9000)
      task.step(null)
      task.text("Found three.")
    },
    reason,
  )
  expect(await runningTask(thread)).toBe(id)

  const { ended } = follow(id)
  carryOn()

  expect(await ended).toEqual([
    { type: "text", text: "Looking" },
    { type: "reasoning", text: "" },
    { type: "step", name: "find_jobs", since: began + 2000, started: began, done: [] },
    { type: "saved" },
    // A watcher that joined in the middle is still told every step that finished, and how long it took.
    {
      type: "step",
      name: null,
      since: began + 9000,
      started: began,
      done: [{ name: "find_jobs", seconds: 7 }],
    },
    { type: "text", text: "Found three." },
    { type: "end", state: "done" },
  ])
  expect(await taskRow(id)).toEqual({ kind: "reply", state: "done", error: null })
  expect(await runningTask(thread)).toBeNull()
  // After the end there is nothing to follow, so a watcher is told how it ended.
  expect(await follow(id).ended).toEqual([{ type: "end", state: "done" }])
})

test("a stopped task ends as cancelled, and a failed one says why in the user's words", async () => {
  const thread = await newThread("general", "")
  const stopped = await startTask(
    "reply",
    thread,
    (task) =>
      new Promise((_, reject) =>
        task.signal.addEventListener("abort", () => reject(task.signal.reason)),
      ),
    reason,
  )
  const first = follow(stopped)
  stopTask(stopped)
  expect((await first.ended).at(-1)).toEqual({ type: "end", state: "cancelled" })
  expect(await taskRow(stopped)).toMatchObject({ state: "cancelled", error: null })
  // A page opened afterwards offers to continue, until something more is said.
  expect(await lastEnd(thread)).toEqual({ state: "cancelled", pressed: false })

  const failed = await startTask(
    "reply",
    thread,
    async () => {
      throw new Error("The provider did not accept that key.")
    },
    reason,
  )
  const end = { type: "end", state: "failed", error: "The provider did not accept that key." }
  expect((await follow(failed).ended).at(-1)).toEqual(end)
  expect(await taskRow(failed)).toMatchObject({ state: "failed", error: end.error })
})

test("a task cut off by a restart is closed, so its conversation is not left busy", async () => {
  const thread = await newThread("general", "")
  const [{ id }] = await query<{ id: string }>(
    "insert into tasks (kind, thread_id, state) values ('reply', $1, 'running') returning id",
    [thread],
  )

  expect(await runningTask(thread)).toBeNull()

  const restarted = "Provenfit restarted before this finished."
  expect(await taskRow(id)).toMatchObject({ state: "failed", error: restarted })
  expect(await follow(id).ended).toEqual([{ type: "end", state: "failed", error: restarted }])
  // The chat says so, and offers to go on from where the turn got to.
  expect(await lastEnd(thread)).toEqual({ state: "failed", error: restarted, pressed: false })
})

test("a reply the user stops keeps what was written so far, under its task", async () => {
  const model = new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunkDelayInMs: 30,
        chunks: [
          { type: "text-start" as const, id: "1" },
          { type: "text-delta" as const, id: "1", delta: "I found " },
          { type: "text-delta" as const, id: "1", delta: "three jobs " },
          { type: "text-delta" as const, id: "1", delta: "that fit." },
          { type: "text-end" as const, id: "1" },
        ],
      }),
    }),
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-opus-5-5" })
  const thread = await newThread("general", "")
  await addMessage(thread, "user", "Any jobs?")

  const id = await startTask("reply", thread, (task) => reply(thread, task), reason)
  const { events, ended } = follow(id)
  // Stop as soon as the first words arrive.
  await vi.waitFor(() => expect(events).toContainEqual({ type: "text", text: "I found " }))
  stopTask(id)

  expect((await ended).at(-1)).toEqual({ type: "end", state: "cancelled" })
  const texts = (await messagesIn(thread)).map((message) => message.text)
  expect(texts[0]).toBe("Any jobs?")
  expect(texts[1]).toMatch(/^I found/)
  expect(texts[1]).not.toContain("that fit.")
  const [call] = await query<{
    task_id: string
    input_tokens: number
    output_tokens: number
    cost_usd: string | null
    error: string | null
  }>("select task_id, input_tokens, output_tokens, cost_usd, error from model_calls")
  expect(call.task_id).toBe(id)
  // The provider charges for what it read and wrote before the stop, so the record is not left at nothing.
  expect(call.input_tokens).toBeGreaterThan(0)
  expect(call.output_tokens).toBeGreaterThan(0)
  expect(Number(call.cost_usd)).toBeGreaterThan(0)
  expect(call.error).not.toBeNull()
})

test("a page opened after a task failed is told why, until something more is said", async () => {
  const thread = await newThread("general", "")
  expect(await lastEnd(thread)).toBeNull()
  await addMessage(thread, "user", "Write a resume for it.")
  const failed = await startTask(
    "skill",
    thread,
    async () => {
      throw new Error("The provider answered with an error.")
    },
    reason,
  )
  await follow(failed).ended
  expect(await lastEnd(thread)).toEqual({
    state: "failed",
    error: "The provider answered with an error.",
    pressed: true,
  })

  // Once the conversation has moved on, the old failure is no longer what the user is looking at.
  await addMessage(thread, "user", "Never mind.")
  expect(await lastEnd(thread)).toBeNull()

  const fine = await startTask("reply", thread, async () => {}, reason)
  await follow(fine).ended
  expect(await lastEnd(thread)).toBeNull()
})

test("two replies asked for at once in one conversation start one task and store one message", async () => {
  const thread = await newThread("general", "")
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  // What each send stores goes in after its task is claimed, so the send that loses stores nothing.
  const send = () =>
    startTask("reply", thread, () => held, reason, {
      first: async () => {
        await addMessage(thread, "user", "Find me frontend jobs.")
        return true
      },
    })
  const ids = await Promise.all([send(), send()])
  const started = ids.filter((id) => id !== null)
  expect(started).toHaveLength(1)
  expect((await messagesIn(thread)).filter((message) => message.role === "user")).toHaveLength(1)
  release()
  await follow(started[0]!).ended
})

test("replies run in two chats at once, and stopping one leaves the other running", async () => {
  const [one, two] = [await newThread("general", ""), await newThread("general", "")]
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  // Each waits for the release, or for its own stop.
  const work = (task: { signal: AbortSignal }) =>
    Promise.race([
      held,
      new Promise<void>((_, reject) => task.signal.addEventListener("abort", () => reject())),
    ])
  const first = await startTask("reply", one, work, reason)
  const second = await startTask("reply", two, work, reason)
  expect(await runningTask(one)).toBe(first)
  expect(await runningTask(two)).toBe(second)

  const stopped = follow(first).ended
  stopTask(first)
  await stopped
  expect(await taskRow(first)).toMatchObject({ state: "cancelled" })
  expect(await runningTask(two)).toBe(second)

  release()
  await follow(second).ended
  expect(await taskRow(second)).toMatchObject({ state: "done" })
})

test("the chats listed as replying are those with a task this process holds, and nothing else is touched", async () => {
  const [held, cutOff] = [await newThread("general", ""), await newThread("general", "")]
  let release = () => {}
  const work = () => new Promise<void>((resolve) => (release = resolve))
  const id = await startTask("reply", held, work, reason)
  // Left running by a process that stopped, and the worker's daily run, which belongs to no chat.
  await query("insert into tasks (kind, thread_id, state) values ('reply', $1, 'running')", [
    cutOff,
  ])
  const [daily] = await query<{ id: string }>(
    "insert into tasks (kind, state) values ('daily_search', 'running') returning id",
  )

  expect([...(await runningThreads())]).toEqual([held])
  // Reading the list closes nothing: the cut-off row waits for its chat to be opened, and the daily run is
  // the worker's.
  expect(await query("select kind, state from tasks where id <> $1 order by kind", [id])).toEqual([
    { kind: "daily_search", state: "running" },
    { kind: "reply", state: "running" },
  ])
  expect(await taskRow(daily.id)).toMatchObject({ state: "running" })

  release()
  await follow(id).ended
})

test("a task whose first step declines is never started and leaves no row", async () => {
  const thread = await newThread("general", "")
  const id = await startTask("reply", thread, async () => {}, reason, { first: async () => false })
  expect(id).toBeNull()
  expect(await query("select 1 from tasks")).toHaveLength(0)
  expect(await runningTask(thread)).toBeNull()
})
