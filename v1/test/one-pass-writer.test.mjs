import assert from "node:assert/strict"
import { createServer } from "node:http"
import { after, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

// Its own database, so no other test's chunks turn up in the writer's search.
const unreachable = await testDatabase("provenfit_test_writer")
const options = { skip: unreachable }

// A stub provider. It tells the calls apart by their prompts, answers each, and keeps every request by kind.
const SHOWS = { "ci/cd": "fact-globex-ci", rust: "" }
let requests = []
const kindOf = (body) => {
  const text = body.messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n")
  if (text.includes("You read one job posting twice over")) return "read-posting"
  if (text.includes("You write a cover letter")) return "write"
  if (/^KEYWORDS\n/m.test(body.messages.at(-1).content)) return "support"
  return "check"
}
const WRITTEN = {
  coverLetter: { greeting: "Hello,", paragraphs: [{ text: "I set up CI/CD at Globex.", citations: ["fact-globex-ci"] }], closing: "Sincerely," },
  resume: {
    headline: "Backend engineer",
    summary: "Backend engineer who ships Go services.",
    skills: ["Python", "Go"],
    experience: [{ experienceIndex: 1, bullets: [{ text: "Set up CI/CD with a GitHub Actions pipeline", citation: "fact-globex-ci" }] }],
    projectNames: [],
  },
  keywordsCovered: ["CI/CD", "Go"],
}
const answer = (kind, body) => {
  if (kind === "read-posting")
    return {
      summary: "Builds backend services.",
      seniority: "mid",
      requirements: [],
      keywords: ["Go", "CI/CD", "Rust"].map((term) => ({ term, aliases: [], kind: "skill", importance: "must", quote: term })),
    }
  if (kind === "support") {
    const terms = [...body.messages.at(-1).content.matchAll(/^- (.+) \(posting: /gm)].map((m) => m[1])
    return { keywords: terms.map((term) => ({ term, evidence: SHOWS[term.toLowerCase()] ?? "" })) }
  }
  if (kind === "write") return WRITTEN
  return { passages: [], unsupported: [] }
}
const server = createServer((request, response) => {
  let raw = ""
  request.on("data", (chunk) => (raw += chunk))
  request.on("end", async () => {
    const body = JSON.parse(raw)
    const kind = kindOf(body)
    requests.push({ kind, body })
    // A posting read takes a moment, so two callers asking at once overlap.
    if (kind === "read-posting") await new Promise((resolve) => setTimeout(resolve, 50))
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

const { query } = await import("@/lib/db")
const { atsKeywordsFor, scoreResume } = await import("@/lib/ats")
const { requirementsFor } = await import("@/lib/requirements")
const { writeApplication } = await import("@/lib/match")

after(() => server.close())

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
/** Facts with one unique to the call, so keyword answers stored by an earlier run are never reused. */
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
    skills: [{ category: "Languages", items: ["Go", "Python"] }],
    projects: [],
    certifications: [],
  },
  preferences: {},
  chunks: [
    chunk("exp-acme", "experience", "Built the billing queue in Go.", 0),
    chunk("exp-globex", "experience", "Maintained the reporting service.", 1),
    chunk("fact-globex-ci", "experience", "At Globex, deployed the reporting service with a GitHub Actions pipeline."),
    chunk("note-run", "skills", crypto.randomUUID()),
  ],
  resumeFileName: "cv.pdf",
  builtAt: "2026-10-01T00:00:00.000Z",
})

/** A posting row of its own, with nothing read yet. */
async function posting() {
  const id = `test/one-pass/${crypto.randomUUID()}`
  const job = {
    id,
    source: "remotive",
    title: "Backend Engineer",
    company: "Initech",
    location: "Remote",
    remote: true,
    url: "https://example.com/job",
    description: "We want Go, CI/CD and Rust.",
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

test("one call reads a posting's requirements and keywords, and both are cached", options, async () => {
  const job = await posting()
  requests = []
  const [requirements, keywords] = await Promise.all([requirementsFor([job]), atsKeywordsFor(job)])
  assert.equal(of("read-posting").length, 1, "the review and the score asking at once share one call")
  assert.equal(requirements.get(job.id).summary, "Builds backend services.")
  assert.deepEqual(
    keywords.map((k) => k.term),
    ["Go", "CI/CD", "Rust"]
  )
  requests = []
  await requirementsFor([job])
  await atsKeywordsFor(job)
  assert.deepEqual(requests, [], "both come from the posting row")
})

test("the writer gets the keyword block and the facts behind it, and the score asks nothing more", options, async () => {
  const kb = knowledge()
  const job = await posting()
  requests = []
  const written = await writeApplication(kb, job, new Array(768).fill(0), "test-run")
  assert.equal(of("read-posting").length, 1, "the posting is read once")
  assert.equal(of("support").length, 1)

  const [write] = of("write")
  const brief = write.body.messages.at(-1).content
  assert.match(brief, /ATS KEYWORDS\n/)
  assert.match(brief, /- Go \(must; shown by chunk exp-acme, under Engineer at Acme\)/)
  assert.match(brief, /- CI\/CD \(must; shown by chunk fact-globex-ci, under Engineer at Globex\)/)
  assert.match(brief, /NOT SHOWN by the facts, so never claim: Rust/)

  // Retrieval found nothing, so the Globex role reaches the writer only through the keyword it shows.
  assert.match(brief, /<chunk id="fact-globex-ci"/)
  assert.match(brief, /<chunk id="exp-globex"/)
  assert.ok(written.evidence.includes("fact-globex-ci") && written.evidence.includes("exp-globex"))
  assert.deepEqual(
    written.docs.resume.experience[1].bullets.map((b) => b.text),
    ["Set up CI/CD with a GitHub Actions pipeline"],
    "the rewritten Globex bullet is kept"
  )
  assert.deepEqual(
    written.docs.resume.experience[0].bullets.map((b) => b.text),
    ["Built the billing queue in Go."],
    "a role the draft left alone keeps its own bullets"
  )
  assert.deepEqual(Object.fromEntries(written.keywordSupport), { "CI/CD": "fact-globex-ci" })

  requests = []
  const report = await scoreResume(
    kb,
    { id: "test-application", runId: "test-run", job, score: 80, evidence: written.evidence, createdAt: "2026-10-01", docs: written.docs },
    written.keywordSupport
  )
  assert.deepEqual(requests, [], "scoring with the plan's support makes no model call")
  assert.deepEqual(
    report.missing.map((m) => [m.term, m.inProfile]),
    [["Rust", false]]
  )
})
