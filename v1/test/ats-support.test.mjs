import assert from "node:assert/strict"
import { createServer } from "node:http"
import { after, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

const unreachable = await testDatabase()
const options = { skip: unreachable }

// A stub provider for the keyword support check. It answers each listed term from SHOWS and records the terms asked.
const SHOWS = { "unit testing": "skill-testing", "ci/cd": "exp-acme-engineer", kubernetes: "rule-remote" }
let asked = []
const server = createServer((request, response) => {
  let body = ""
  request.on("data", (chunk) => (body += chunk))
  request.on("end", () => {
    const terms = [...JSON.parse(body).messages.at(-1).content.matchAll(/^- (.+) \(posting: /gm)].map((m) => m[1])
    asked.push(terms)
    const keywords = terms.map((term) => ({ term, evidence: SHOWS[term.toLowerCase()] ?? "" }))
    response.writeHead(200, { "content-type": "application/json" })
    response.end(
      JSON.stringify({
        id: "stub",
        object: "chat.completion",
        created: 0,
        model: "stub",
        choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify({ keywords }) }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      })
    )
  })
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
process.env.AI_PROVIDER = "openai-compatible"
process.env.AI_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`
process.env.AI_MODEL_SMART = "stub"

const { query } = await import("@/lib/db")
const { scoreResume, supportFor } = await import("@/lib/ats")
const { store } = await import("@/lib/store")

after(() => server.close())

const chunk = (id, kind, text, experienceIndex) => ({
  id,
  kind,
  title: id,
  header: `Jordan Rivera > ${id}`,
  context: "",
  text,
  experienceIndex,
  status: "confirmed",
  source: "resume:cv.pdf",
  note: "",
  updatedAt: "2026-10-01",
  vector: [],
})
const profile = {
  name: "Jordan Rivera",
  headline: "Backend engineer",
  email: "jordan@example.com",
  phone: "555 0100",
  location: "Remote",
  links: [],
  summary: "Backend engineer.",
  experience: [
    { title: "Engineer", company: "Acme", location: "Remote", start: "2022", end: "Present", bullets: ["Built the billing queue in Go."] },
  ],
  education: [],
  skills: [{ category: "Languages", items: ["Go"] }],
  projects: [],
  certifications: [],
}
/** Facts with one unique to the call, so answers stored by an earlier run or another test are never reused. */
const knowledge = (deploys = "Deploys the billing queue with a GitHub Actions pipeline.") => ({
  profile,
  preferences: {},
  chunks: [
    chunk("exp-acme-engineer", "experience", `Built the billing queue in Go. ${deploys}`, 0),
    chunk("skill-testing", "skills", "Jest, Vitest"),
    chunk("rule-remote", "guidance", "Remote roles only."),
    chunk("note-run", "skills", crypto.randomUUID()),
  ],
  resumeFileName: "cv.pdf",
  builtAt: "2026-10-01T00:00:00.000Z",
})
const keyword = (term, quote = term) => ({ term, aliases: [], importance: "must", kind: "skill", quote })

/** The support each call returns, and the terms each model request asked about. */
async function supports(kb, keywords) {
  asked = []
  const support = await supportFor(kb, keywords)
  return { support: Object.fromEntries(support), asked }
}

test("a posting whose keywords were all seen makes no call", options, async () => {
  const kb = knowledge()
  const first = await supports(kb, [keyword("unit testing"), keyword("CI/CD"), keyword("Rust")])
  assert.deepEqual(first.asked, [["unit testing", "CI/CD", "Rust"]])
  // Another posting, in other spelling and with other quotes.
  const second = await supports(kb, [keyword("ci/cd", "CI/CD pipelines"), keyword("Unit Testing", "unit tests")])
  assert.deepEqual(second.asked, [])
  assert.deepEqual(second.support, { "ci/cd": "exp-acme-engineer", "Unit Testing": "skill-testing" })
})

test("a posting with two new keywords asks about only those two", options, async () => {
  const kb = knowledge()
  await supports(kb, [keyword("unit testing"), keyword("Rust")])
  const next = await supports(kb, [keyword("Rust"), keyword("CI/CD"), keyword("unit testing"), keyword("Terraform")])
  assert.deepEqual(next.asked, [["CI/CD", "Terraform"]])
  assert.deepEqual(next.support, { "CI/CD": "exp-acme-engineer", "unit testing": "skill-testing" })
})

test("a changed fact asks again", options, async () => {
  const kb = knowledge()
  await supports(kb, [keyword("CI/CD")])
  const edited = { ...kb, chunks: kb.chunks.map((c) => (c.id === "exp-acme-engineer" ? { ...c, text: "Built the billing queue in Go." } : c)) }
  const again = await supports(edited, [keyword("CI/CD")])
  assert.deepEqual(again.asked, [["CI/CD"]])
})

test("a cited fact that is not evidence supports nothing, stored or fresh", options, async () => {
  const kb = knowledge()
  assert.deepEqual((await supports(kb, [keyword("Kubernetes")])).support, {})
  const stored = await supports(kb, [keyword("Kubernetes")])
  assert.deepEqual(stored, { support: {}, asked: [] })
})

test("the ATS score from stored answers equals the uncached one", options, async () => {
  const kb = knowledge()
  const id = `test/ats-support/${crypto.randomUUID()}`
  const job = {
    id,
    source: "remotive",
    title: "Backend Engineer",
    company: "Globex",
    location: "Remote",
    remote: true,
    url: "https://example.com/job",
    description: "We want Go, unit testing, CI/CD, Kubernetes and Rust.",
    tags: [],
    salary: "",
    postedAt: "2026-10-01",
  }
  await query(
    "insert into jobs (id, memory_key, content_hash, source, posting, embedding) values ($1, $1, $1, 'remotive', $2, $3)",
    [id, job, `[${new Array(768).fill(0).join(",")}]`]
  )
  await store.saveAtsKeywords(id, ["Go", "unit testing", "CI/CD", "Kubernetes", "Rust"].map((t) => keyword(t)))
  const application = {
    id: "test-application",
    runId: "test-run",
    job,
    score: 80,
    evidence: [],
    createdAt: "2026-10-01",
    docs: {
      coverLetter: { greeting: "Hello,", paragraphs: [], closing: "Sincerely," },
      resume: {
        headline: "Backend engineer",
        summary: "Backend engineer who builds queues in Go.",
        experience: [{ experienceIndex: 0, bullets: [{ text: "Built the billing queue in Go.", citation: "exp-acme-engineer" }] }],
        skills: ["Go"],
        projectNames: [],
      },
    },
  }
  asked = []
  const { scoredAt: _, ...uncached } = await scoreResume(kb, application)
  assert.equal(asked.length, 1, "the first score asks")
  asked = []
  const { scoredAt: __, ...stored } = await scoreResume(kb, application)
  assert.deepEqual(asked, [], "the second reads stored answers")
  assert.deepEqual(stored, uncached)
  assert.deepEqual(
    uncached.missing.map((m) => [m.term, m.inProfile]),
    [
      ["unit testing", true],
      ["CI/CD", true],
      ["Kubernetes", false],
      ["Rust", false],
    ]
  )
})
