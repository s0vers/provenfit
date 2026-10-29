import assert from "node:assert/strict"
import { createServer } from "node:http"
import { after, before, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

const unreachable = await testDatabase("provenfit_test_upload")
const options = { skip: unreachable }

// A stub provider: a resume reads as an empty profile, and a document as no facts, so nothing is embedded.
const emptyProfile = {
  name: "",
  headline: "",
  email: "",
  phone: "",
  location: "",
  links: [],
  summary: "",
  experience: [],
  education: [],
  skills: [],
  projects: [],
  certifications: [],
}
const server = createServer(async (request, response) => {
  let body = ""
  for await (const chunk of request) body += chunk
  const answer = body.includes("convert a resume")
    ? emptyProfile
    : { facts: [] }
  response.writeHead(200, { "content-type": "application/json" })
  response.end(
    JSON.stringify({
      id: "stub",
      object: "chat.completion",
      created: 0,
      model: "stub",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: JSON.stringify(answer) },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    })
  )
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
process.env.AI_PROVIDER = "openai-compatible"
process.env.AI_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`
process.env.AI_MODEL_SMART = "stub"

const { query } = await import("@/lib/db")
const { startTask, untilSettled } = await import("@/lib/tasks")
const profileRoute = await import("@/app/api/profile/route")
const documentsRoute = await import("@/app/api/knowledge/documents/route")

// Fresh bytes each time, so the sources cache never answers in place of the model.
const upload = (route, field, name) => {
  const body = new FormData()
  body.append(
    field,
    new File([`# Jordan Rivera ${crypto.randomUUID()}`], name, {
      type: "text/markdown",
    })
  )
  return route.POST(
    new Request("http://localhost/upload", { method: "POST", body })
  )
}
const resume = () => upload(profileRoute, "resume", "jordan.md")
const document = () => upload(documentsRoute, "document", "notes.md")
const events = (id, type) =>
  query(
    "select payload from task_events where task_id = $1 and type = $2 order by seq",
    [id, type]
  ).then((rows) => rows.map((r) => r.payload))
const row = (id) =>
  query(
    "select kind, subject, status, input, result from tasks where id = $1",
    [id]
  ).then((rows) => rows[0])

before(async () => {
  if (unreachable) return
  await query("delete from tasks where subject = 'knowledge'")
  await query("delete from profile")
})
after(() => {
  server.close()
  return globalThis.provenfitPool?.end()
})

test(
  "a resume upload answers 202 and runs read, extract, facts, embed and conflicts in order",
  options,
  async () => {
    const response = await resume()
    assert.equal(response.status, 202)
    const { taskId } = await response.json()
    await untilSettled(taskId)

    const task = await row(taskId)
    assert.equal(task.kind, "resume")
    assert.equal(task.subject, "knowledge")
    assert.equal(task.status, "done")
    // Only the name is stored; the bytes stay in the closure.
    assert.deepEqual(task.input, { fileName: "jordan.md" })
    assert.deepEqual(Object.keys(task.result), ["summary"])
    assert.deepEqual(
      (await events(taskId, "stage")).map((s) => s.stage),
      ["read", "extract", "facts", "embed", "conflicts"]
    )
  }
)

test(
  "a document upload answers 202 and ends with its summary",
  options,
  async () => {
    const response = await document()
    assert.equal(response.status, 202)
    const { taskId } = await response.json()
    await untilSettled(taskId)

    const task = await row(taskId)
    assert.equal(task.kind, "document")
    assert.equal(task.subject, "knowledge")
    assert.equal(task.status, "done")
    assert.deepEqual(task.input, { fileName: "notes.md" })
    assert.deepEqual(task.result.summary.added, [])
    // The stub finds no facts, so the upload stops after extracting.
    assert.deepEqual(
      (await events(taskId, "stage")).map((s) => s.stage),
      ["read", "extract"]
    )
  }
)

test(
  "an upload during another answers 409 with the live task's id",
  options,
  async () => {
    let release
    const holder = await startTask(
      "resume",
      { subject: "knowledge" },
      () => new Promise((resolve) => (release = resolve))
    )
    for (const start of [resume, document]) {
      const response = await start()
      assert.equal(response.status, 409)
      assert.deepEqual(await response.json(), { taskId: holder.taskId })
    }
    release({ summary: null })
    await untilSettled(holder.taskId)
  }
)

test("an upload of the wrong type answers 400", options, async () => {
  const body = new FormData()
  body.append("resume", new File(["x"], "photo.png", { type: "image/png" }))
  const response = await profileRoute.POST(
    new Request("http://localhost/upload", { method: "POST", body })
  )
  assert.equal(response.status, 400)
})
