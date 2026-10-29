import assert from "node:assert/strict"
import { createServer } from "node:http"
import { after, beforeEach, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

// Stored verdicts and traces go to a database of this file's own, or nowhere when Postgres is down, so other test
// files checking claims at the same time cannot answer for these.
const unreachable = await testDatabase("provenfit_test_claims")

// A stub provider that answers the claim check with whatever the test sets: an answer, or a function of the
// passages sent. Each call's passages are kept.
let answer = { passages: [], unsupported: [] }
let sent = []
const server = createServer((request, response) => {
  let body = ""
  request.on("data", (chunk) => (body += chunk))
  request.on("end", () => {
    const passages = [...JSON.parse(body).messages.at(-1).content.matchAll(/^\[([^\]]+)\] (.*)$/gm)].map(([, location, text]) => ({
      location,
      text,
    }))
    sent.push(passages)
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
            message: { role: "assistant", content: JSON.stringify(typeof answer === "function" ? answer(passages) : answer) },
            finish_reason: "stop",
          },
        ],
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
const { query } = await import("@/lib/db")

after(() => server.close())
beforeEach(async () => {
  sent = []
  if (!unreachable) await query("delete from claim_verdicts")
})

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

// The stub's verdict on each passage by its text, so a check of some passages answers as a check of all would.
const byText = {
  "I built the billing queue in Go.": { evidence: ["c1"] },
  "I scaled it to a million users.": { evidence: ["made-up-chunk"] },
  "I led a team of eight and have not used Django.": {
    evidence: ["", ""],
    unsupported: [
      { kind: "adds", claim: "led a team of eight", reason: "The resume names no team." },
      { kind: "lacks", claim: "have not used Django", reason: "" },
    ],
  },
  "I rewrote the billing queue in Rust.": { evidence: [""], unsupported: [{ kind: "adds", claim: "in Rust", reason: "" }] },
  "Engineer who builds queues": { evidence: ["c1"] },
  "Built the billing queue": { evidence: ["c1"] },
  "Cut queue latency by 40%": { evidence: [""], unsupported: [{ kind: "adds", claim: "by 40%", reason: "No number is given." }] },
}
const perPassage = (passages) => ({
  passages: passages.map(({ location, text }) => ({ location, evidence: byText[text].evidence })),
  unsupported: passages.flatMap(({ location, text }) => (byText[text].unsupported ?? []).map((u) => ({ location, ...u }))),
})
const withBullets = (paragraphs, bullets) => ({
  ...docs(paragraphs, "Engineer who builds queues"),
  resume: {
    headline: "",
    summary: "Engineer who builds queues",
    experience: [{ experienceIndex: 0, bullets: bullets.map((text) => ({ text, citation: "" })) }],
    skills: [],
  },
})
const application = withBullets(
  ["I built the billing queue in Go.", "I scaled it to a million users.", "I led a team of eight and have not used Django."],
  ["Built the billing queue", "Cut queue latency by 40%"]
)
// The revise rewrote P3 and nothing else.
const revised = withBullets(
  ["I built the billing queue in Go.", "I scaled it to a million users.", "I rewrote the billing queue in Rust."],
  ["Built the billing queue", "Cut queue latency by 40%"]
)
const withoutTime = ({ checkedAt, ...rest }) => (assert.ok(checkedAt), rest)
const cached = { skip: unreachable }

const stillFlagged = [
  { location: "P2", text: "I scaled it to a million users." },
  { location: "B0.1", text: "Cut queue latency by 40%" },
]

test("checking passing documents twice makes no model call the second time", cached, async () => {
  answer = perPassage
  const passing = withBullets(["I built the billing queue in Go."], ["Built the billing queue"])
  const first = await checkClaims(kb, passing)
  assert.equal(sent.length, 1)
  // Whitespace is not part of a passage, so a reflowed paragraph is the same passage.
  const reflowed = { ...passing, coverLetter: { ...passing.coverLetter, paragraphs: [{ text: " I built the billing\nqueue in Go.", citations: [] }] } }
  const second = await checkClaims(kb, passing)
  const third = await checkClaims(kb, reflowed)
  assert.equal(sent.length, 1, "no second call")
  assert.deepEqual(withoutTime(second), withoutTime(first))
  assert.deepEqual(withoutTime(third), withoutTime(first))
})

test("a flagged passage is sent again on the next check, and a passing one is not", cached, async () => {
  answer = perPassage
  const first = await checkClaims(kb, application)
  sent = []
  const second = await checkClaims(kb, application)
  assert.deepEqual(sent, [[stillFlagged[0], { location: "P3", text: "I led a team of eight and have not used Django." }, stillFlagged[1]]])
  assert.deepEqual(withoutTime(second), withoutTime(first))
})

test("a recheck after a revise sends only the passage the revise changed and those still flagged", cached, async () => {
  answer = perPassage
  await checkClaims(kb, application)
  sent = []
  await checkClaims(kb, revised)
  assert.deepEqual(sent, [[stillFlagged[0], { location: "P3", text: "I rewrote the billing queue in Rust." }, stillFlagged[1]]])
})

test("a changed confirmed fact sends every passage again, and other facts change nothing", cached, async () => {
  answer = perPassage
  await checkClaims(kb, application)
  const guess = { ...kb.chunks[0], id: "inferred-k8s", kind: "skills", text: "Kubernetes", status: "inferred" }
  await checkClaims({ ...kb, chunks: [...kb.chunks, guess] }, application)
  assert.equal(sent[1].length, 3, "an unconfirmed fact is not read by the check, so only the flagged passages go again")
  const edited = { ...kb, chunks: [{ ...kb.chunks[0], text: "Built the billing queue in Go and Rust." }] }
  await checkClaims(edited, application)
  assert.equal(sent[2].length, 6, "every passage but the headline")
})

test("stored and new verdicts merge into what a fresh full check returns", cached, async () => {
  answer = perPassage
  await checkClaims(kb, application)
  const merged = await checkClaims(kb, revised)
  await query("delete from claim_verdicts")
  sent = []
  const full = await checkClaims(kb, revised)
  assert.equal(sent[0].length, 6, "the fresh check sent every passage")
  assert.deepEqual(withoutTime(merged), withoutTime(full))
  assert.deepEqual(full.unsupported, [
    { location: "P3", claim: "in Rust", reason: "No resume chunk supports this." },
    { location: "B0.1", claim: "by 40%", reason: "No number is given." },
    { location: "P2", claim: "I scaled it to a million users.", reason: "No resume chunk supports this." },
  ])
})
