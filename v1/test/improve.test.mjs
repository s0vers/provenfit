import assert from "node:assert/strict"
import { createServer } from "node:http"
import { after, beforeEach, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

// Its own database, so stored claim verdicts and keyword answers from other test files cannot answer for these.
const unreachable = await testDatabase("provenfit_test_improve")
const options = { skip: unreachable }

// A stub provider. It tells the calls apart by their prompts, answers each, and keeps every request by kind.
let edits = []
let flag = () => []
let requests = []
const lastMessage = (body) => body.messages.at(-1).content
const kindOf = (body) => {
  const text = body.messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n")
  if (text.includes("You read one job posting twice over")) return "read-posting"
  if (text.includes("You make small edits")) return "improve"
  if (/^KEYWORDS\n/m.test(lastMessage(body))) return "support"
  return "check"
}
const passagesOf = (body) => [...lastMessage(body).matchAll(/^\[([^\]]+)\] (.*)$/gm)].map(([, location, text]) => ({ location, text }))
const answer = (kind, body) => {
  if (kind === "read-posting")
    return {
      summary: "Builds backend services.",
      seniority: "mid",
      requirements: [],
      keywords: ["Go", "Kafka", "CI/CD", "Rust"].map((term) => ({ term, aliases: [], kind: "skill", importance: "must", quote: term })),
    }
  if (kind === "support") {
    const terms = [...lastMessage(body).matchAll(/^- (.+) \(posting: /gm)].map((m) => m[1])
    return { keywords: terms.map((term) => ({ term, evidence: term === "CI/CD" ? "fact-globex-ci" : "" })) }
  }
  if (kind === "improve") return { edits }
  // Every passage is listed with evidence, so the ones not flagged are stored as passed.
  const passages = passagesOf(body)
  return { passages: passages.map((p) => ({ location: p.location, evidence: ["c1"] })), unsupported: flag(passages) }
}
const server = createServer((request, response) => {
  let raw = ""
  request.on("data", (chunk) => (raw += chunk))
  request.on("end", () => {
    const body = JSON.parse(raw)
    const kind = kindOf(body)
    requests.push({ kind, body })
    response.writeHead(200, { "content-type": "application/json" })
    response.end(
      JSON.stringify({
        id: "stub",
        object: "chat.completion",
        created: 0,
        model: "stub",
        choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(answer(kind, body)) }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      })
    )
  })
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
process.env.AI_PROVIDER = "openai-compatible"
process.env.AI_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`
process.env.AI_MODEL_SMART = "stub"

const { applyEdits, keywordsLost } = await import("@/lib/resume-edits")
const { query } = await import("@/lib/db")
const { improveForAts } = await import("@/lib/ats")
const { checkClaims } = await import("@/lib/claims")

after(() => {
  server.close()
  return globalThis.provenfitPool?.end()
})
beforeEach(async () => {
  requests = []
  flag = () => []
  if (!unreachable) await query("delete from claim_verdicts")
})

const of = (kind) => requests.filter((r) => r.kind === kind)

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
const role = (title, company, bullets) => ({ title, company, location: "Remote", start: "2020", end: "2022", bullets })
/** Facts with one unique to the call, so keyword answers stored by an earlier test are never reused. */
const knowledge = () => ({
  profile: {
    name: "Jordan Rivera",
    headline: "Backend engineer",
    email: "jordan@example.com",
    phone: "555 0100",
    location: "Remote",
    links: [],
    summary: "Backend engineer.",
    experience: [role("Engineer", "Acme", ["Built the billing queue in Go."]), role("Engineer", "Globex", ["Maintained the reporting service."])],
    education: [],
    skills: [{ category: "Languages", items: ["Go", "Python", "Kafka"] }],
    projects: [],
    certifications: [],
  },
  preferences: {},
  chunks: [
    chunk("exp-acme", "experience", "Built the billing queue in Go with Kafka.", 0),
    chunk("exp-globex", "experience", "Maintained the reporting service.", 1),
    chunk("fact-globex-ci", "experience", "At Globex, deployed the reporting service with a GitHub Actions pipeline."),
    chunk("note-run", "skills", crypto.randomUUID()),
  ],
  resumeFileName: "cv.pdf",
  builtAt: "2026-10-01T00:00:00.000Z",
})
const resume = (acme = "Built the billing queue in Go.", globex = "Maintained the reporting service.") => ({
  headline: "Backend engineer",
  summary: "Backend engineer who ships Go services.",
  skills: ["Go", "Python"],
  experience: [
    { experienceIndex: 0, bullets: [{ text: acme, citation: "exp-acme" }] },
    { experienceIndex: 1, bullets: [{ text: globex, citation: "exp-globex" }] },
  ],
  projectNames: [],
})

/** A posting row of its own, with nothing read yet. */
async function posting() {
  const id = `test/improve/${crypto.randomUUID()}`
  const job = {
    id,
    source: "remotive",
    title: "Backend Engineer",
    company: "Initech",
    location: "Remote",
    remote: true,
    url: "https://example.com/job",
    description: "We want Go, Kafka, CI/CD and Rust.",
    tags: [],
    salary: "",
    postedAt: "2026-10-01",
  }
  await query(
    "insert into jobs (id, memory_key, content_hash, source, posting, embedding) values ($1, $1, $1, 'remotive', $2, $3)",
    [id, job, `[${new Array(768).fill(0).join(",")}]`]
  )
  return job
}
const application = async (docsResume, claimCheck) => ({
  id: "test-improve",
  runId: "test-improve-run",
  job: await posting(),
  score: 80,
  evidence: [],
  createdAt: "2026-10-01",
  docs: {
    coverLetter: { greeting: "Hello,", paragraphs: [{ text: "I built a billing queue in Go.", citations: ["exp-acme"] }], closing: "Sincerely," },
    resume: docsResume,
    keywordsCovered: [],
  },
  ...(claimCheck && { claimCheck }),
})

const KAFKA = { old: "billing queue in Go.", new: "billing queue in Go with Kafka." }
const CI = { old: "the reporting service.", new: "the reporting service and its CI/CD pipeline." }

test("edits apply by exact match, and one that matches nothing is dropped and reported", () => {
  const { resume: edited, applied, dropped } = applyEdits(knowledge(), resume(), [
    KAFKA,
    { old: "Led a team of 9 engineers", new: "Led a team of 9 engineers with Kafka" },
    { old: "Go", new: "Golang" },
  ])
  assert.equal(edited.experience[0].bullets[0].text, "Built the billing queue in Go with Kafka.")
  assert.equal(edited.experience[1].bullets[0].text, "Maintained the reporting service.", "a passage no edit names is left as it was")
  assert.deepEqual(
    applied.map((e) => e.location),
    ["B0.0"]
  )
  assert.deepEqual(
    dropped.map((d) => d.reason),
    ["matches no text on the resume", "matches 3 places"]
  )
})

test("an edit to the contact block or a role is refused, and so is a skill the profile lacks", () => {
  const { resume: edited, applied, dropped } = applyEdits(knowledge(), resume(), [
    { old: "jordan@example.com", new: "jordan@acme.dev" },
    { old: "Engineer at Acme", new: "Staff Engineer at Acme" },
    { old: "Backend engineer who ships", new: "Backend engineer (jordan@example.com) who ships" },
    { old: "Go, Python", new: "Go, Python, Rust" },
    { old: "Go, Python", new: "Go, Python, Kafka" },
  ])
  assert.deepEqual(
    dropped.map((d) => d.reason),
    ["touches the contact block", "changes a role", "touches the contact block", "lists Rust, not in your skills"]
  )
  assert.deepEqual(
    applied.map((e) => e.location),
    ["K"]
  )
  assert.deepEqual(edited.skills, ["Go", "Python", "Kafka"])
  assert.equal(edited.summary, "Backend engineer who ships Go services.")
  assert.equal(edited.experience.length, 2, "no edit adds a role")
})

test("an edit that rewords a posting keyword away is caught", () => {
  const go = { term: "Go", aliases: [], kind: "skill", importance: "must", quote: "Go" }
  assert.deepEqual(
    keywordsLost({ old: "queue in Go.", new: "queue in Golang." }, [go]).map((k) => k.term),
    ["Go"]
  )
  assert.deepEqual(keywordsLost(KAFKA, [go]), [])
})

test("Improve makes no edit call when the score is near what the profile supports", options, async () => {
  const kb = knowledge()
  edits = [KAFKA]
  const result = await improveForAts(kb, await application(resume("Built the billing queue in Go with Kafka.", "Set up CI/CD for the reporting service.")))
  assert.equal(result.changed, false)
  assert.match(result.note, /^No change: the score is within 10 points/)
  assert.equal(of("improve").length, 0)
  assert.equal(of("check").length, 0)
})

test("one edit call; a rejected edit is dropped with its reason and the rest are kept", options, async () => {
  const kb = knowledge()
  edits = [
    KAFKA,
    CI,
    { old: "jordan@example.com", new: "jordan@acme.dev" },
    { old: "Led a team of 9 engineers", new: "Led a team of 9 engineers on Kafka" },
    { old: "ships Go services", new: "ships Golang services" },
  ]
  flag = (passages) =>
    passages
      .filter((p) => p.text.includes("CI/CD"))
      .map((p) => ({ location: p.location, kind: "adds", claim: "its CI/CD pipeline", reason: "No chunk says so." }))
  const result = await improveForAts(kb, await application(resume()))

  assert.equal(of("improve").length, 1, "one round")
  assert.equal(result.changed, true)
  const roles = result.docs.resume.experience
  assert.equal(roles[0].bullets[0].text, "Built the billing queue in Go with Kafka.", "the supported edit stands")
  assert.equal(roles[1].bullets[0].text, "Maintained the reporting service.", "the flagged edit is undone")
  assert.ok(result.ats.matched.some((m) => m.term === "Kafka"))
  assert.ok(!result.claimCheck.unsupported.some((u) => u.location === "B1.0"), "the undone passage carries no flag")
  assert.match(result.note, /^Added 1 keyword in 1 bullet\. ATS score \d+ to \d+\. Dropped 4 edits: /)
  for (const reason of ["drops Go", "matches no text on the resume", "touches the contact block", "failed the claim check: No chunk says so."])
    assert.ok(result.note.includes(reason), reason)
})

test("only the passages the edits changed go to the claim check", options, async () => {
  const kb = knowledge()
  const before = await application(resume("Built the billing queue in Go for the finance team."))
  // The writer's check, which stores every passage it passed.
  const prior = await checkClaims(kb, before.docs, before.runId)
  assert.deepEqual(
    passagesOf(of("check")[0].body).map((p) => p.location),
    ["P1", "S", "B0.0"]
  )
  requests = []
  edits = [{ old: "for the finance team.", new: "with Kafka for the finance team." }]
  const result = await improveForAts(kb, { ...before, claimCheck: prior })

  assert.equal(result.changed, true)
  assert.equal(of("check").length, 1)
  assert.deepEqual(passagesOf(of("check")[0].body), [{ location: "B0.0", text: "Built the billing queue in Go with Kafka for the finance team." }])
})
