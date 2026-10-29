import assert from "node:assert/strict"
import { after, before, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

const unreachable = await testDatabase()
const options = { skip: unreachable }

const { query } = await import("@/lib/db")
const { store } = await import("@/lib/store")
const { startTask, untilSettled } = await import("@/lib/tasks")
const reviseRoute = await import("@/app/api/applications/[id]/revise/route")

const ID = "application-tasks-test"
const subject = `application:${ID}`
const context = (id = ID) => ({ params: Promise.resolve({ id }) })
const url = (path) => `http://localhost/api/applications/${ID}/${path}`
const json = (body) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
})
const revise = (body, id) =>
  reviseRoute.POST(new Request(url("revise"), json(body)), context(id))
const undo = (id) =>
  reviseRoute.DELETE(
    new Request(url("revise"), { method: "DELETE" }),
    context(id)
  )
const taskRow = async (id) =>
  (
    await query(
      "select kind, subject, status, error, input from tasks where id = $1",
      [id]
    )
  )[0]

/** Holds the application's subject with a stand-in task until release() is called. */
async function hold(kind = "revise") {
  let release
  const { taskId } = await startTask(
    kind,
    { subject },
    () => new Promise((resolve) => (release = resolve))
  )
  return {
    taskId,
    release: async () => {
      release({})
      await untilSettled(taskId)
    },
  }
}

before(async () => {
  if (unreachable) return
  await query("delete from tasks where subject like 'application:%'")
  await query("delete from applications where id = $1", [ID])
  await store.saveApplication({
    id: ID,
    runId: "application-tasks-test-run",
    job: { id: "application-tasks-test-job", title: "Engineer" },
    score: 80,
    docs: { resume: {}, coverLetter: { paragraphs: [] } },
    evidence: [],
    createdAt: new Date().toISOString(),
  })
})
after(() => globalThis.provenfitPool?.end())

test(
  "revise answers 202 with a task on the application, which fails as a task",
  options,
  async () => {
    const started = await revise({ improve: true })
    assert.equal(started.status, 202)
    const { taskId } = await started.json()
    await untilSettled(taskId)
    const task = await taskRow(taskId)
    assert.equal(task.kind, "revise")
    assert.equal(task.subject, subject)
    assert.deepEqual(task.input, { improve: true })
    // The test database has no resume, so the edit stops before any model call.
    assert.equal(task.status, "failed")
    assert.match(task.error, /resume/)
  }
)

test("undo answers 202 with an undo task", options, async () => {
  const started = await undo()
  assert.equal(started.status, 202)
  const { taskId } = await started.json()
  await untilSettled(taskId)
  const task = await taskRow(taskId)
  assert.equal(task.kind, "undo")
  assert.equal(task.subject, subject)
  assert.equal(task.status, "failed")
})

test(
  "a second Improve, and an Undo, during an edit get the edit's task",
  options,
  async () => {
    const edit = await hold()
    try {
      const again = await revise({ instruction: "Lead with React" })
      assert.equal(again.status, 409)
      assert.deepEqual(await again.json(), { taskId: edit.taskId })
      const undone = await undo()
      assert.equal(undone.status, 409)
      assert.deepEqual(await undone.json(), { taskId: edit.taskId })
    } finally {
      await edit.release()
    }
  }
)

test("bad input and a missing application are refused", options, async () => {
  assert.equal((await revise({ instruction: "x" })).status, 400)
  assert.equal((await revise({ improve: true }, "no-such-app")).status, 404)
  assert.equal((await undo("no-such-app")).status, 404)
})
