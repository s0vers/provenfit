import assert from "node:assert/strict"
import { createServer } from "node:http"
import { after, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

// Traces go to the test database, or nowhere when Postgres is down; what the check returns is what is checked.
await testDatabase()

// A stub provider that answers the claim check with whatever the test sets.
let answer = { passages: [], unsupported: [] }
const server = createServer((request, response) => {
  request.resume()
  request.on("end", () => {
    response.writeHead(200, { "content-type": "application/json" })
    response.end(
      JSON.stringify({
        id: "stub",
        object: "chat.completion",
        created: 0,
        model: "stub",
        choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(answer) }, finish_reason: "stop" }],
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

after(() => server.close())

const kb = {
  profile: { name: "Jordan Rivera", experience: [] },
  preferences: {},
  chunks: [
    {
      id: "exp-acme-engineer",
      kind: "experience",
      title: "Engineer",
      header: "Jordan Rivera > Engineer",
      context: "",
      text: "Built the billing queue in Go.",
      status: "confirmed",
      source: "resume:cv.pdf",
      note: "",
      updatedAt: "2026-10-01",
      vector: [],
    },
  ],
  resumeFileName: "cv.pdf",
  builtAt: "2026-10-01T00:00:00.000Z",
}
const docs = (paragraphs, summary) => ({
  coverLetter: { greeting: "", paragraphs: paragraphs.map((text) => ({ text, citations: [] })), closing: "Sincerely," },
  resume: { headline: "", summary, experience: [], skills: [] },
})

test("supported claims stay out of the result and unsupported ones keep their quote", async () => {
  answer = {
    passages: [
      { location: "P1", evidence: ["c1", ""] },
      { location: "S", evidence: ["c1"] },
    ],
    unsupported: [{ location: "P1", kind: "adds", claim: "led a team of eight", reason: "The resume names no team." }],
  }
  const check = await checkClaims(
    kb,
    docs(["I built the billing queue in Go and led a team of eight."], "Engineer who builds queues")
  )
  assert.deepEqual(check.unsupported, [{ location: "P1", claim: "led a team of eight", reason: "The resume names no team." }])
})

test("a claim naming no real chunk flags its whole passage once, unless it is already quoted", async () => {
  answer = {
    passages: [
      { location: "P1", evidence: ["c1"] },
      { location: "P2", evidence: ["made-up-chunk", ""] },
      { location: "S", evidence: ["made-up-chunk"] },
    ],
    unsupported: [{ location: "S", kind: "adds", claim: "ten years of Go", reason: "" }],
  }
  const check = await checkClaims(
    kb,
    docs(["I built the billing queue in Go.", "I scaled it to a million users."], "Engineer with ten years of Go")
  )
  assert.deepEqual(check.unsupported, [
    { location: "S", claim: "ten years of Go", reason: "No resume chunk supports this." },
    { location: "P2", claim: "I scaled it to a million users.", reason: "No resume chunk supports this." },
  ])
})

test("a claim that the candidate lacks something is dropped, and does not flag its passage", async () => {
  answer = {
    passages: [
      { location: "P1", evidence: ["c1", ""] },
      { location: "S", evidence: ["c1"] },
    ],
    unsupported: [{ location: "P1", kind: "lacks", claim: "I have not used Django", reason: "The resume is silent on Django." }],
  }
  const check = await checkClaims(
    kb,
    docs(["I built the billing queue in Go. I have not used Django."], "Engineer who builds queues")
  )
  assert.deepEqual(check.unsupported, [])
})
