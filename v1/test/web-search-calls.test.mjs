import assert from "node:assert/strict"
import { createServer } from "node:http"
import { after, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

const unreachable = await testDatabase()
const options = { skip: unreachable }

// A stub of Anthropic's Messages API. Each test queues the answers; every request body is kept.
let answers = []
let requests = []
const server = createServer((request, response) => {
  let body = ""
  request.on("data", (chunk) => (body += chunk))
  request.on("end", () => {
    requests.push(JSON.parse(body))
    response.writeHead(200, { "content-type": "application/json" })
    response.end(JSON.stringify(answers.shift()))
  })
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
process.env.AI_PROVIDER = "anthropic"
process.env.ANTHROPIC_API_KEY = "stub"
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`

const { query } = await import("@/lib/db")
const { searchWebForJobs, titlesToSearch } = await import("@/lib/jobs/web-search")

after(() => server.close())

const message = (content, stop_reason = "end_turn") => ({
  id: "msg_stub",
  type: "message",
  role: "assistant",
  model: "claude-haiku-5-5",
  content,
  stop_reason,
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
})
const searched = (id, urls) => [
  { type: "server_tool_use", id, name: "web_search", input: { query: "jobs" } },
  {
    type: "web_search_tool_result",
    tool_use_id: id,
    content: urls.map((url) => ({ type: "web_search_result", url, title: "Job", encrypted_content: "x", page_age: null })),
  },
]
const refused = (id) => [
  { type: "server_tool_use", id, name: "web_search", input: { query: "more jobs" } },
  {
    type: "web_search_tool_result",
    tool_use_id: id,
    content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" },
  },
]
const posting = (url) => ({
  title: "Frontend Engineer",
  company: "Acme",
  location: "Remote",
  remote: true,
  url,
  description: "A role.",
  postedAt: "",
})
const answer = (urls) => ({ type: "text", text: JSON.stringify({ postings: urls.map(posting) }) })

const criteria = { query: "", location: "", remoteOnly: false, onlyEligible: true, includeSeen: true, sources: ["web"], minScore: 70 }
const search = (titles, runId = `web-${crypto.randomUUID()}`) => searchWebForJobs({ criteria, titles, home: null, runId })

/** traceAttempt writes without awaiting, so the row lands a moment after the call returns. */
async function stored(runId) {
  for (let i = 0; i < 40; i++) {
    const rows = await query("select ok, error from llm_calls where run_id = $1", [runId])
    if (rows.length) return rows[0]
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error(`No llm_calls row for ${runId}.`)
}

const GREENHOUSE = "https://boards.greenhouse.io/acme/jobs/1"

test("a search asks for the plan's first three distinct titles, not all of them", async () => {
  const titles = ["Frontend Engineer", "Engineer Frontend", "React Developer", "UI Engineer", "Web Developer", "Design Engineer"]
  assert.deepEqual(titlesToSearch(titles), ["Frontend Engineer", "React Developer", "UI Engineer"])

  requests = []
  answers = [message([...searched("s1", [GREENHOUSE]), answer([GREENHOUSE])])]
  await search(titles)
  const ask = requests[0].messages.at(-1).content.map((p) => p.text).join("")
  assert.match(ask, /"React Developer"/)
  assert.doesNotMatch(ask, /Web Developer|Design Engineer/, "titles past the third are left out")
  const system = requests[0].system.map((p) => p.text).join("")
  assert.match(system, /You have 5 searches and 6 page reads/, "the model is told its budget")
  assert.match(system, /return every posting you found so far/)
})

test("a paused turn is sent back, and the resumed turn's postings are kept", async () => {
  requests = []
  answers = [message(searched("s1", [GREENHOUSE]), "pause_turn"), message([answer([GREENHOUSE])])]
  const postings = await search(["Frontend Engineer"])
  assert.equal(requests.length, 2, "one request per round")
  const resent = JSON.stringify(requests[1].messages)
  assert.match(resent, /server_tool_use/, "the paused turn goes back with the second request")
  assert.deepEqual(
    postings.map((p) => p.url),
    [GREENHOUSE],
    "a link the first round found grounds the second round's posting"
  )
})

test("the stored call counts each dropped posting and the refused searches", options, async () => {
  const runId = `web-${crypto.randomUUID()}`
  answers = [
    message([
      ...searched("s1", [GREENHOUSE, "https://dailyremote.com/remote-job/frontend-1"]),
      ...refused("s2"),
      answer([GREENHOUSE, "https://dailyremote.com/remote-job/frontend-1", "https://acme.example/careers/invented"]),
    ]),
  ]
  const postings = await search(["Frontend Engineer"], runId)
  assert.equal(postings.length, 1)
  const { ok, error } = await stored(runId)
  assert.equal(ok, true)
  assert.match(error, /Returned 3, gated 1, ungrounded 1, kept 1/)
  assert.match(error, /1 round, last stop end_turn/)
  assert.match(error, /tools web_search 2/)
  assert.match(error, /1 refused at the limit/)
})

test("a search that runs out of searches and returns nothing says so in the stored call", options, async () => {
  const runId = `web-${crypto.randomUUID()}`
  answers = [message([...searched("s1", [GREENHOUSE]), ...refused("s2"), answer([])])]
  await assert.rejects(search(["Frontend Engineer"], runId), /found no open postings/)
  const { ok, error } = await stored(runId)
  assert.equal(ok, false)
  assert.match(error, /Returned 0, gated 0, ungrounded 0, kept 0/)
  assert.match(error, /1 refused at the limit/)
})
