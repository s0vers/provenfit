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

const atsRoute = await import("@/app/api/applications/[id]/ats/route")
const checkRoute = await import("@/app/api/applications/[id]/check/route")
const scoreRoute = await import("@/app/api/applications/[id]/score/route")
const writeRoute = await import("@/app/api/applications/route")

const postTo = (route, path, id) =>
  route.POST(new Request(url(path), { method: "POST" }), context(id))
const write = (body) =>
  writeRoute.POST(new Request("http://localhost/api/applications", json(body)))
const RUN = "application-tasks-test-run"
const JOB = { id: "application-tasks-test-job", title: "Engineer" }
const saveRun = (status) =>
  store.saveRun({
    id: RUN,
    criteria: { query: "test", minScore: 70 },
    createdAt: new Date().toISOString(),
    status,
    sources: [],
    jobs: [JOB],
    ranked: [],
    judged: {},
    applications: {},
  })

for (const [kind, route] of [
  ["ats", atsRoute],
  ["check", checkRoute],
  ["score", scoreRoute],
]) {
  test(
    `${kind} answers 202 with its task, and 409 with a live edit's`,
    options,
    async () => {
      const started = await postTo(route, kind)
      assert.equal(started.status, 202)
      const { taskId } = await started.json()
      await untilSettled(taskId)
      const task = await taskRow(taskId)
      assert.equal(task.kind, kind)
      assert.equal(task.subject, subject)
      assert.equal(task.status, "failed")

      const edit = await hold()
      try {
        const conflict = await postTo(route, kind)
        assert.equal(conflict.status, 409)
        assert.deepEqual(await conflict.json(), { taskId: edit.taskId })
      } finally {
        await edit.release()
      }
      assert.equal((await postTo(route, kind, "no-such-app")).status, 404)
    }
  )
}

test("a retry that fails keeps the stored warning", options, async () => {
  const warnings = { "score-missing": "Review timed out" }
  await store.updateApplication(ID, (latest) => ({ ...latest, warnings }))
  const { taskId } = await (await postTo(scoreRoute, "score")).json()
  await untilSettled(taskId)
  assert.equal((await taskRow(taskId)).status, "failed")
  assert.deepEqual((await store.application(ID)).warnings, warnings)
})

test(
  "writing answers 202 with a task on the posting, and 409 with the live one",
  options,
  async () => {
    await query("delete from tasks where subject = $1", [`posting:${JOB.id}`])
    await saveRun("done")
    const started = await write({ runId: RUN, jobId: JOB.id })
    assert.equal(started.status, 202)
    const { taskId } = await started.json()
    await untilSettled(taskId)
    const task = await taskRow(taskId)
    assert.equal(task.kind, "write")
    assert.equal(task.subject, `posting:${JOB.id}`)
    assert.deepEqual(task.input, { runId: RUN, jobId: JOB.id })
    assert.equal(task.status, "failed")
    assert.match(task.error, /resume/)

    let release
    const holder = await startTask(
      "write",
      { subject: `posting:${JOB.id}` },
      () => new Promise((resolve) => (release = resolve))
    )
    const conflict = await write({ runId: RUN, jobId: JOB.id })
    assert.equal(conflict.status, 409)
    assert.deepEqual(await conflict.json(), { taskId: holder.taskId })
    release({})
    await untilSettled(holder.taskId)

    assert.equal((await write({ runId: RUN, jobId: "nope" })).status, 404)
    assert.equal((await write({ runId: RUN })).status, 400)
  }
)

test(
  "writing during a running search answers 409 with the search task's id",
  options,
  async () => {
    // The search subject is left alone: search-task.test.mjs holds it from another process.
    await saveRun("running")
    try {
      const refused = await write({ runId: RUN, jobId: JOB.id })
      assert.equal(refused.status, 409)
      const body = await refused.json()
      assert.match(body.error, /still running/)
      // The live search's id, or null when the run outlived its task.
      assert.ok(body.taskId === null || typeof body.taskId === "string")
    } finally {
      await saveRun("done")
    }
  }
)
