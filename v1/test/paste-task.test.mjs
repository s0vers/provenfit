import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { after, before, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

const unreachable = await testDatabase()
const options = { skip: unreachable }

const { query } = await import("@/lib/db")
const { liveTask, startTask, untilSettled } = await import("@/lib/tasks")
const pasteRoute = await import("@/app/api/applications/paste/route")

const subject = (content) =>
  `paste:${createHash("sha256").update(content).digest("hex").slice(0, 32)}`
const post = (fields) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.append(name, value)
  return pasteRoute.POST(
    new Request("http://localhost/api/applications/paste", {
      method: "POST",
      body,
    })
  )
}
const taskRow = async (id) =>
  (
    await query(
      "select kind, subject, status, error, input from tasks where id = $1",
      [id]
    )
  )[0]
const link = "https://example.com/jobs/paste-task-test"

before(async () => {
  if (unreachable) return
  await query("delete from tasks where kind = 'paste'")
})
after(() => globalThis.provenfitPool?.end())

test(
  "POST /api/applications/paste answers 202 with a task id, and 409 with the live one while it runs",
  options,
  async () => {
    // A stand-in holds the paste's subject, so the second start meets a paste that is still running.
    let release
    const holder = await startTask(
      "paste",
      { subject: subject(link) },
      () => new Promise((resolve) => (release = resolve))
    )
    const conflict = await post({ url: link })
    assert.equal(conflict.status, 409)
    assert.deepEqual(await conflict.json(), { taskId: holder.taskId })
    assert.equal((await liveTask(subject(link)))?.id, holder.taskId)
    release({})
    await untilSettled(holder.taskId)

    const started = await post({ url: link })
    assert.equal(started.status, 202)
    const { taskId } = await started.json()
    assert.equal(typeof taskId, "string")
    assert.notEqual(taskId, holder.taskId)
    // The test database has no resume, so the paste fails at once, as a task.
    await untilSettled(taskId)
    const task = await taskRow(taskId)
    assert.equal(task.kind, "paste")
    assert.equal(task.subject, subject(link))
    assert.equal(task.status, "failed")
    assert.match(task.error, /resume/)
    assert.deepEqual(task.input, { kind: "link", url: link })

    assert.equal((await post({ url: "ftp://example.com" })).status, 400)
    assert.equal((await post({ url: link, text: "x" })).status, 400)
  }
)

test(
  "the subject hashes the pasted text or the file's bytes, and the row keeps neither",
  options,
  async () => {
    const text =
      `Staff engineer at Example. ${"Requirements and duties. ".repeat(10)}`.trim()
    const fromText = await (await post({ text })).json()
    await untilSettled(fromText.taskId)
    const textTask = await taskRow(fromText.taskId)
    assert.equal(textTask.subject, subject(text))
    assert.deepEqual(textTask.input, { kind: "text" })

    const bytes = new TextEncoder().encode(`${text} From a file.`)
    const fromFile = await (
      await post({
        document: new File([bytes], "posting.md", { type: "text/markdown" }),
      })
    ).json()
    await untilSettled(fromFile.taskId)
    const fileTask = await taskRow(fromFile.taskId)
    assert.equal(fileTask.subject, subject(bytes))
    assert.deepEqual(fileTask.input, { kind: "file", name: "posting.md" })
  }
)
