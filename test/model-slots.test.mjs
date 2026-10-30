import assert from "node:assert/strict"
import { createServer } from "node:http"
import { after, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

const unreachable = await testDatabase()

// A stub provider that refuses every call at once, so a review or write ends soon after it starts, and counts
// the calls it was sent.
let calls = 0
const server = createServer((request, response) => {
  calls++
  request.resume()
  request.on("end", () => {
    response.writeHead(400, { "content-type": "application/json" })
    response.end(JSON.stringify({ error: { message: "stub" } }))
  })
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
process.env.AI_PROVIDER = "openai-compatible"
process.env.AI_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`
process.env.AI_MODEL_SMART = "stub"

const { MODEL_SLOTS, withModelSlot } = await import("@/lib/match/slots")
const { storage } = await import("@/lib/tasks/context")
const { EMBEDDING_DIMENSIONS } = await import("@/lib/embedding-config")

after(() => {
  server.close()
  return globalThis.provenfitPool?.end()
})

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms))

/** A unit of work that holds its slot until let go. */
function blocker() {
  let letGo
  const held = new Promise((resolve) => (letGo = resolve))
  let started = false
  const done = withModelSlot(async () => {
    started = true
    await held
  })
  return {
    done,
    letGo,
    get started() {
      return started
    },
  }
}

/** Runs work as if inside a task, with a signal the test can abort. */
function inTask(work) {
  const controller = new AbortController()
  const task = {
    id: "slots-test",
    signal: controller.signal,
    emit: async () => undefined,
    warn: async () => undefined,
    stage: async () => undefined,
  }
  return { controller, done: storage.run(task, work) }
}

const settled = (promise) => {
  const state = { settled: false }
  promise.then(
    () => (state.settled = true),
    () => (state.settled = true)
  )
  return state
}

test("no more than MODEL_SLOTS units run at once, and waiters start in order", async () => {
  let running = 0
  let most = 0
  const order = []
  await Promise.all(
    Array.from({ length: MODEL_SLOTS * 3 }, (_, i) =>
      withModelSlot(async () => {
        order.push(i)
        most = Math.max(most, ++running)
        await tick(5)
        running--
      })
    )
  )
  assert.equal(most, MODEL_SLOTS)
  assert.deepEqual(
    order,
    order.toSorted((a, b) => a - b)
  )
})

test("work nested in a held slot runs at once, so a write inside a paste or search cannot deadlock", async () => {
  // Every slot is held by outer work that then waits on two nested units, as a paste waits on its review and write.
  const results = await Promise.race([
    Promise.all(
      Array.from({ length: MODEL_SLOTS }, () =>
        withModelSlot(() =>
          Promise.all([
            withModelSlot(async () => "review"),
            withModelSlot(async () => "write"),
          ])
        )
      )
    ),
    tick(1000).then(() => "deadlocked"),
  ])
  assert.notEqual(results, "deadlocked")
  assert.equal(results.length, MODEL_SLOTS)
})

test("a cancelled waiter stops waiting and takes no slot", async () => {
  const holders = Array.from({ length: MODEL_SLOTS }, blocker)
  let ran = false
  const waiter = inTask(() =>
    withModelSlot(async () => {
      ran = true
    })
  )
  const next = blocker()
  await tick()
  waiter.controller.abort(new Error("cancelled"))
  await assert.rejects(waiter.done, /cancelled/)
  assert.equal(ran, false)
  // The slot the first holder frees goes to the next waiter, not to the cancelled one.
  holders[0].letGo()
  await tick()
  assert.equal(next.started, true)
  for (const h of [...holders, next]) h.letGo()
  await Promise.all([...holders, next].map((h) => h.done))
})

test("a cancelled holder frees its slot at once, even while its work ignores the signal", async () => {
  let letGo
  const stubborn = inTask(() =>
    withModelSlot(() => new Promise((resolve) => (letGo = resolve)))
  )
  const others = Array.from({ length: MODEL_SLOTS - 1 }, blocker)
  const waiter = blocker()
  await tick()
  assert.equal(waiter.started, false)
  stubborn.controller.abort(new Error("cancelled"))
  await tick()
  assert.equal(waiter.started, true)
  // The work finishing later must not free a second slot.
  letGo()
  await stubborn.done
  const extra = blocker()
  await tick()
  assert.equal(extra.started, false)
  for (const h of [...others, waiter, extra]) h.letGo()
  await Promise.all([...others, waiter, extra].map((h) => h.done))
})

const kb = {
  profile: {
    name: "Jordan Lee",
    headline: "Engineer",
    email: "",
    phone: "",
    experience: [],
    projects: [],
    skills: [],
    education: [],
  },
  preferences: {},
  chunks: [],
}
const job = {
  id: "model-slots-1",
  source: "remotive",
  title: "Frontend Engineer",
  company: "Acme",
  location: "Worldwide",
  remote: true,
  url: "http://127.0.0.1:9/jobs/1",
  description: "Build the billing UI in React. ".repeat(10),
  tags: [],
  salary: "",
  postedAt: "2026-10-20",
}
const vector = Array(EMBEDDING_DIMENSIONS).fill(0.01)

test(
  "reviews and writes wait for the same slots",
  { skip: unreachable },
  async () => {
    const { judge, writeApplication } = await import("@/lib/match")
    const holders = Array.from({ length: MODEL_SLOTS }, blocker)
    await tick()
    calls = 0
    const review = judge(kb, job, vector)
    const write = writeApplication(kb, job, vector)
    review.catch(() => undefined)
    write.catch(() => undefined)
    const reviewState = settled(review)
    const writeState = settled(write)
    await tick(200)
    assert.equal(calls, 0)
    assert.equal(reviewState.settled, false)
    assert.equal(writeState.settled, false)
    for (const h of holders) h.letGo()
    // The stub refuses every call, so both end in an error once they run.
    await assert.rejects(review)
    await assert.rejects(write)
    assert.ok(calls > 0)
  }
)

test(
  "a review nested in a held slot runs while every other slot is taken",
  { skip: unreachable },
  async () => {
    const { judge } = await import("@/lib/match")
    const others = Array.from({ length: MODEL_SLOTS - 1 }, blocker)
    const outcome = await Promise.race([
      withModelSlot(() => judge(kb, job, vector)).then(
        () => "ran",
        () => "ran"
      ),
      tick(5000).then(() => "deadlocked"),
    ])
    assert.equal(outcome, "ran")
    for (const h of others) h.letGo()
    await Promise.all(others.map((h) => h.done))
  }
)
