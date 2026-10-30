// The free part of the search eval: no model is called. Restores the snapshot, replays the recorded board responses
// (a board URL with no recording answers 404), takes the stored search plan, and runs the search as far as the
// hybrid ranking on local embeddings. Prints the gold fetched, kept by prepareJobs, in the rerank window, and in
// the top 25. The web source and the link checks are left out, since both read the live web.
// It restores into a database of its own, provenfit_eval, inside the Postgres container --db names. Name a scratch
// pgvector container, not the one holding your data, since it copies the dump there and drops that database.
// Usage: node --import ./scripts/ts-register.mjs scripts/search-eval/hybrid-recall.mjs --db <container> --port <its port>
import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { parseArgs } from "node:util"

const {
  values: { db: CONTAINER, port, "back-to-back": backToBack },
} = parseArgs({
  options: {
    "back-to-back": { type: "boolean", default: false },
    db: { type: "string" },
    port: { type: "string" },
  },
})
if (!CONTAINER || !port)
  throw new Error("Name a scratch Postgres container and its published port: --db <container> --port <port>.")
const DIR = ".audit/search-eval"
const EVAL_DB = "provenfit_eval"
process.env.DATABASE_URL = `postgres://provenfit:provenfit@localhost:${port}/${EVAL_DB}`
for (const key of ["ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "AI_BASE_URL"]) delete process.env[key]

const psql = (args) => execFileSync("docker", ["exec", CONTAINER, ...args], { stdio: "pipe" }).toString()
execFileSync("docker", ["cp", `${DIR}/snapshot.dump`, `${CONTAINER}:/tmp/search-eval.dump`])
psql(["dropdb", "-U", "provenfit", "--if-exists", "--force", EVAL_DB])
psql(["createdb", "-U", "provenfit", EVAL_DB])
psql(["pg_restore", "-U", "provenfit", "-d", EVAL_DB, "--no-owner", "/tmp/search-eval.dump"])

const cache = JSON.parse(await readFile(`${DIR}/http-cache.json`, "utf8"))
const replay = { hit: 0, miss: 0 }
globalThis.fetch = async (input) => {
  const url = typeof input === "string" ? input : input.url
  if (!cache[url]) {
    replay.miss++
    return new Response("not recorded", { status: 404 })
  }
  replay.hit++
  return new Response(cache[url].body, { status: cache[url].status, headers: { "content-type": "application/json" } })
}

const { jobSources } = await import("../../lib/jobs/sources.ts")
const { basePlan, searchTitles, storedPlan } = await import("../../lib/jobs/search-plan.ts")
const { homeFrom } = await import("../../lib/eligibility.ts")
const { currentKnowledgeBase } = await import("../../lib/knowledge.ts")
const { embedPostings, prepareJobs, seenJobs } = await import("../../lib/pipeline.ts")
const { rankJobs } = await import("../../lib/rag/retrieve.ts")
const { FUNNEL, funnelCaps } = await import("../../lib/funnel.ts")
const { store } = await import("../../lib/store.ts")
const { sourceIds } = await import("../../lib/domain.ts")
const { sameJob } = await import("./identity.mjs")

const gold = JSON.parse(await readFile(`${DIR}/gold.json`, "utf8")).postings.filter((g) => g.inGold)
const isGold = (g, j) => [g, ...(g.aliases ?? [])].some((a) => sameJob(a, j))
const found = (jobs) => gold.filter((g) => jobs.some((j) => isGold(g, j))).length

const kb = await currentKnowledgeBase()
const stored = await storedPlan(kb)
const SOURCES = sourceIds.filter((s) => s !== "web")
const criteria = { query: "", location: "", remoteOnly: false, minScore: 70, sources: SOURCES, includeSeen: true, onlyEligible: true }
const titles = searchTitles(criteria, stored ?? basePlan(kb))
const home = homeFrom(kb.profile, kb.preferences)
const fetched = (
  await Promise.all(SOURCES.map((s) => jobSources[s].fetch({ criteria, titles, home, runId: "hybrid-recall" }).catch(() => [])))
).flat()
const { jobs, nonJobs } = prepareJobs(fetched, criteria, titles, home)
const { postings } = await embedPostings(jobs)

/** One pass of the ranking stage as runSearch runs it, hiding what memory holds when `memory` is on. */
async function rank(memory) {
  const decided = await store.decidedBefore(postings)
  const seen = memory ? (await store.seenBefore(postings)).difference(decided) : new Set()
  const candidates = postings.filter((_, i) => !decided.has(i) && !seen.has(i))
  const ranked = rankJobs(
    kb,
    candidates.map((c) => c.job),
    candidates.map((c) => c.vector),
    await store.verdictFeedback()
  )
  const byId = new Map(candidates.map((c) => [c.job.id, c.job]))
  return { order: ranked.map((r) => byId.get(r.jobId)), hidden: seen.size, caps: funnelCaps(candidates.length) }
}

const first = await rank(false)
const recall = ({ order, caps }, among = gold) => {
  const count = (jobs) => among.filter((g) => jobs.some((j) => isGold(g, j))).length
  return { inWindow: count(order.slice(0, caps.rerank)), in120: count(order.slice(0, FUNNEL.rerank.max)), top25: count(order.slice(0, 25)) }
}
const result = {
  gold: gold.length,
  plan: stored ? "stored" : "base",
  titles: titles.length,
  replay,
  fetched: fetched.length,
  nonJobs,
  prepared: jobs.length,
  window: first.caps.rerank,
  goldFetched: found(fetched),
  goldPrepared: found(jobs),
  goldPrepared100: found(jobs.slice(0, 100)),
  ...recall(first),
}
if (backToBack) {
  // Memory starts empty; the first search's review stands in for the rerank, which needs a model, as its top.
  await store.forgetJobs()
  const reviewed = first.order.slice(0, first.caps.review)
  const run = { id: "hybrid-recall-1", jobs: first.order, judged: Object.fromEntries(reviewed.map((j) => [j.id, {}])), applications: {} }
  await store.markShown(run, seenJobs(run))
  const unreviewed = gold.filter((g) => jobs.some((j) => isGold(g, j)) && !reviewed.some((j) => isGold(g, j)))
  const second = await rank(true)
  result.backToBack = { hidden: second.hidden, unreviewedGold: unreviewed.length, second: recall(second, unreviewed) }
}
console.log(JSON.stringify(result))
await globalThis.provenfitPool?.end()
process.exit(0)
