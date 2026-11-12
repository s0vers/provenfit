import assert from "node:assert/strict"
import { createServer } from "node:http"
import { after, test } from "node:test"

import { z } from "zod"

import { testDatabase } from "./test-db.mjs"

const unreachable = await testDatabase()
const options = { skip: unreachable }

// A stub provider. Each test sets answer; by default it accepts the request and never answers.
const stall = () => {}
let answer = stall
let requests = []
const server = createServer((request, response) => {
  requests.push({ at: performance.now(), response })
  server.emit("model-request", response)
  answer(response, requests.length)
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
process.env.AI_PROVIDER = "openai-compatible"
process.env.AI_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`
process.env.AI_MODEL_SMART = "stub"

const { query } = await import("@/lib/db")
const { routes } = await import("@/lib/ai")
const { chat } = await import("@/lib/chat")
const { generateJson } = await import("@/lib/llm")
const { cancelTask, startTask, untilSettled } = await import("@/lib/tasks")

const write = () =>
  generateJson(z.object({ letter: z.string() }), {
    purpose: "write",
    system: "Write the letter.",
    parts: [{ type: "text", text: "A posting." }],
  })
const subject = () => `posting:stall-${crypto.randomUUID()}`
const events = (id, type) =>
  query(
    "select payload from task_events where task_id = $1 and type = $2 order by seq",
    [id, type]
  ).then((rows) => rows.map((r) => r.payload))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const json = (response, status, body, headers = {}) => {
  response.writeHead(status, { "content-type": "application/json", ...headers })
  response.end(JSON.stringify(body))
}
const tooMany = (response) =>
  json(
    response,
    429,
    { error: { message: "Slow down." } },
    { "retry-after": "1" }
  )
const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
const letter = (response) =>
  json(response, 200, {
    id: "stub",
    object: "chat.completion",
    created: 0,
    model: "stub",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: '{"letter":"Dear team"}' },
        finish_reason: "stop",
      },
    ],
    usage,
  })

/** traceAttempt writes without awaiting, so the rows land a moment after the call fails. */
async function calls(taskId, count) {
  for (let i = 0; i < 40; i++) {
    const rows = await query(
      "select ok, error from llm_calls where task_id = $1 order by id",
      [taskId]
    )
    if (rows.length >= count) return rows
    await sleep(25)
  }
  throw new Error(`Fewer than ${count} llm_calls rows for ${taskId}.`)
}

let conversation
after(async () => {
  if (!unreachable) {
    await query(
      "delete from llm_calls where task_id in (select id from tasks where subject like 'posting:stall-%')"
    )
    await query("delete from tasks where subject like 'posting:stall-%'")
    if (conversation) {
      await query("delete from chat_messages where conversation_id = $1", [
        conversation,
      ])
      await query("delete from chat_conversations where id = $1", [
        conversation,
      ])
    }
  }
  server.closeAllConnections()
  server.close()
  await globalThis.provenfitPool?.end()
})

test(
  "a stalled write fails within its budget plus one retry, naming the step",
  options,
  async () => {
    routes.write.timeoutMs = 300
    answer = stall
    requests = []
    const begun = performance.now()
    const started = await startTask(
      "write",
      { subject: subject(), budgetMs: 60_000 },
      write
    )
    await untilSettled(started.taskId)
    const elapsed = performance.now() - begun

    // A timeout retries without waiting.
    assert.ok(elapsed >= 600, `failed after ${elapsed} ms, before two tries`)
    assert.ok(elapsed < 1500, `failed after ${elapsed} ms`)
    assert.equal(requests.length, 2)
    const message = "Writing the letter and resume timed out after 0.3 s."
    const [task] = await query(
      "select status, error from tasks where id = $1",
      [started.taskId]
    )
    assert.deepEqual(task, { status: "failed", error: message })
    assert.deepEqual(await events(started.taskId, "retry"), [
      { purpose: "write", attempt: 2, message },
    ])
    const usage = await events(started.taskId, "usage")
    assert.deepEqual(
      usage.map((u) => [u.purpose, u.model, u.ok]),
      [
        ["write", "stub", false],
        ["write", "stub", false],
      ]
    )
    const rows = await calls(started.taskId, 2)
    assert.deepEqual(
      rows.map((r) => r.ok),
      [false, false]
    )
  }
)

test(
  "cancelling the task aborts an in-flight call at once, with no retry",
  options,
  async () => {
    routes.write.timeoutMs = 30_000
    answer = stall
    requests = []
    const requested = new Promise((resolve) =>
      server.once("model-request", resolve)
    )
    let outcome
    const started = await startTask(
      "write",
      { subject: subject(), budgetMs: 60_000 },
      () => (outcome = write().then(() => "answered", (error) => error))
    )
    const response = await requested
    const closed = new Promise((resolve) => response.once("close", resolve))

    const begun = performance.now()
    assert.equal(await cancelTask(started.taskId), "cancelled")
    const error = await outcome
    await closed
    assert.ok(
      performance.now() - begun < 500,
      `stopped after ${performance.now() - begun} ms`
    )
    assert.ok(error instanceof Error)
    assert.doesNotMatch(error.message, /timed out/)

    await sleep(100)
    assert.equal(requests.length, 1)
    assert.deepEqual(await events(started.taskId, "retry"), [])
    const [row] = await calls(started.taskId, 1)
    assert.equal(row.ok, false)
  }
)

test(
  "a 429 waits as long as retry-after asks, then tries again",
  options,
  async () => {
    routes.write.timeoutMs = 5000
    answer = (response, n) => (n === 1 ? tooMany(response) : letter(response))
    requests = []
    const started = await startTask(
      "write",
      { subject: subject(), budgetMs: 60_000 },
      write
    )
    await untilSettled(started.taskId)

    const [task] = await query(
      "select status, result from tasks where id = $1",
      [started.taskId]
    )
    assert.equal(task.status, "done")
    assert.deepEqual(task.result.value, { letter: "Dear team" })
    assert.equal(requests.length, 2)
    const gap = requests[1].at - requests[0].at
    assert.ok(gap >= 950 && gap < 1500, `retried after ${gap} ms`)
    const [retry] = await events(started.taskId, "retry")
    assert.equal(retry.attempt, 2)
    assert.match(retry.message, /^Writing the letter and resume failed: /)
  }
)

test(
  "a cancel during the wait before a retry stops it with no second request",
  options,
  async () => {
    routes.write.timeoutMs = 5000
    answer = tooMany
    requests = []
    let outcome
    const started = await startTask(
      "write",
      { subject: subject(), budgetMs: 60_000 },
      () => (outcome = write().then(() => "answered", (error) => error))
    )
    while (!(await events(started.taskId, "retry")).length) await sleep(10)

    const begun = performance.now()
    assert.equal(await cancelTask(started.taskId), "cancelled")
    const error = await outcome
    assert.ok(
      performance.now() - begun < 300,
      `stopped after ${performance.now() - begun} ms`
    )
    assert.ok(error instanceof Error)
    await sleep(1200)
    assert.equal(requests.length, 1)
  }
)

test(
  "chat's timeout is an idle timeout: a slow, steady stream finishes",
  options,
  async () => {
    routes.chat.timeoutMs = 300
    const words = Array.from({ length: 8 }, (_, i) => `word${i} `)
    answer = async (response) => {
      response.writeHead(200, { "content-type": "text/event-stream" })
      const send = (body) => response.write(`data: ${JSON.stringify(body)}\n\n`)
      const chunk = (delta, finish_reason = null) => ({
        id: "stub",
        object: "chat.completion.chunk",
        created: 0,
        model: "stub",
        choices: [{ index: 0, delta, finish_reason }],
      })
      // 8 parts 100 ms apart: 800 ms in all, longer than the 300 ms timeout, but never 300 ms of silence.
      for (const word of words) {
        send(chunk({ role: "assistant", content: word }))
        await sleep(100)
      }
      send(chunk({}, "stop"))
      send({ ...chunk({}), choices: [], usage })
      response.end("data: [DONE]\n\n")
    }
    requests = []

    let text = ""
    const begun = performance.now()
    for await (const event of chat("Hello", null)) {
      if (event.type === "conversation") conversation = event.id
      if (event.type === "text") text += event.text
      assert.notEqual(event.type, "error")
    }
    assert.ok(performance.now() - begun >= 800)
    assert.equal(text, words.join(""))
    assert.equal(requests.length, 1)
  }
)
