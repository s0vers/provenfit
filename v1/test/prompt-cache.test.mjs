import assert from "node:assert/strict"
import { createServer } from "node:http"
import { after, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

// Traces go to the test database, or nowhere when Postgres is down; the requests are what is checked.
await testDatabase()

// A stub provider that answers every structured call with an empty list and keeps each request body.
let requests = []
const server = createServer((request, response) => {
  let body = ""
  request.on("data", (chunk) => (body += chunk))
  request.on("end", () => {
    const parsed = JSON.parse(body)
    requests.push(parsed)
    const empty = JSON.stringify(parsed.messages.at(-1).content.includes("KEYWORDS") ? { keywords: [] } : { passages: [], unsupported: [] })
    response.writeHead(200, { "content-type": "application/json" })
    response.end(
      JSON.stringify({
        id: "stub",
        object: "chat.completion",
        created: 0,
        model: "stub",
        choices: [{ index: 0, message: { role: "assistant", content: empty }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      })
    )
  })
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
process.env.AI_PROVIDER = "openai-compatible"
process.env.AI_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`
process.env.AI_MODEL_SMART = "stub"

const { checkClaims } = await import("@/lib/claims")
const { supportFor } = await import("@/lib/ats")

after(() => server.close())

const chunk = (id, kind, text, status = "confirmed") => ({
  id,
  kind,
  title: id,
  header: `Jordan Rivera > ${id}`,
  context: "",
  text,
  status,
  source: "resume:cv.pdf",
  note: "",
  updatedAt: "2026-10-01",
  vector: [],
})
const kb = {
  profile: { name: "Jordan Rivera", experience: [{ title: "Engineer", company: "Acme", bullets: [] }] },
  preferences: {},
  chunks: [
    chunk("exp-acme-engineer", "experience", "Built the billing queue in Go."),
    chunk("skill-testing", "skills", "Jest, Vitest"),
    chunk("rule-remote", "guidance", "Remote roles only."),
    chunk("inferred-k8s", "skills", "Kubernetes", "inferred"),
  ],
  resumeFileName: "cv.pdf",
  builtAt: "2026-10-01T00:00:00.000Z",
}
const docs = (letter, summary) => ({
  coverLetter: { paragraphs: [{ text: letter }], closing: "Sincerely," },
  resume: { headline: "", summary, experience: [], skills: [] },
})

/** The messages of one request: the cached context and system prompt first, then the per-call user message. */
async function prompts(call) {
  requests = []
  await call()
  assert.equal(requests.length, 1)
  return requests[0].messages
}

test("the claim check sends the same resume prefix for every posting", async () => {
  const first = await prompts(() => checkClaims(kb, docs("I built the billing queue at Acme.", "Engineer who builds queues")))
  const second = await prompts(() => checkClaims(kb, docs("I tested every service I shipped.", "Engineer who tests")))
  const prefix = (messages) => messages.filter((m) => m.role === "system")
  assert.deepEqual(prefix(first), prefix(second), "the context and system prompt match byte for byte")
  assert.match(first[0].content, /Built the billing queue in Go/, "the resume is in the cached context")
  assert.doesNotMatch(first[0].content, /rule-remote|inferred-k8s/, "only confirmed career facts are")
  assert.notEqual(first.at(-1).content, second.at(-1).content, "the passages differ")
  assert.doesNotMatch(first.at(-1).content, /Built the billing queue in Go/, "the user message carries no resume")
})

test("the keyword support check sends the same facts prefix for every posting", async () => {
  const keyword = (term, quote) => ({ term, importance: "must", quote })
  const first = await prompts(() => supportFor(kb, [keyword("unit testing", "unit testing")]))
  const second = await prompts(() => supportFor(kb, [keyword("CI/CD", "CI/CD pipelines"), keyword("Go", "Go")]))
  const prefix = (messages) => messages.filter((m) => m.role === "system")
  assert.deepEqual(prefix(first), prefix(second), "the context and system prompt match byte for byte")
  assert.match(first[0].content, /skill-testing/, "the facts are in the cached context")
  assert.notEqual(first.at(-1).content, second.at(-1).content, "the keywords differ")
  assert.doesNotMatch(first.at(-1).content, /skill-testing/, "the user message carries no facts")
})
